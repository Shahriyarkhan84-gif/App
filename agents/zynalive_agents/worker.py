"""Background worker: runs the LangGraph agents continuously.

- Consumes `ai_jobs` (enqueued by Postgres RPCs: chat messages, reports,
  tickets, stream ends, translation requests) with SKIP LOCKED, so any number
  of worker replicas can share the queue.
- Schedules periodic jobs: AI CEO briefing, fraud sweep, recommendations.
- Executes AI proposals once an owner has approved them.

Run: `python -m zynalive_agents.worker` (see Dockerfile).
"""

from __future__ import annotations

import logging
import signal
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from dataclasses import dataclass
from typing import Callable

from .config import Settings
from .db import MEDIA_KINDS, Database
from .graphs.ceo import build_ceo_graph
from .graphs.creator_assist import build_creator_graph
from .graphs.fraud import build_fraud_graph
from .graphs.moderation import build_message_graph, build_report_graph
from .graphs.recommendations import build_recommendations_graph
from .graphs.support import build_support_graph
from .graphs.translation import build_translation_graph
from .llm import LLM, ClaudeLLM, LLMRefusal
from .media.pipeline import OUTPUT_BUCKET, FFmpegTools, MediaTools, process_media
from .media.storage import R2Storage, RoutedStorage, Storage, SupabaseStorage
from .media.subtitles import Transcriber, generate_subtitles
from .search_sync import PineconeIndex, SearchIndex, sync_live_rooms

log = logging.getLogger("zynalive.worker")


@dataclass
class MediaContext:
    """What the media queue needs: object storage and the encoder."""
    storage: Storage
    tools: MediaTools
    preset: str = "medium"
    transcriber: Transcriber | None = None  # subtitles run only when a speech-to-text engine is available


def build_dispatch(db: Database, llm: LLM, media: MediaContext | None = None) -> dict[str, Callable[[dict], dict]]:
    """Maps ai_jobs.kind -> a function running the matching graph on the job payload."""
    message = build_message_graph(db, llm)
    report = build_report_graph(db, llm)
    fraud = build_fraud_graph(db, llm)
    support = build_support_graph(db, llm)
    creator = build_creator_graph(db, llm)
    translation = build_translation_graph(db, llm)
    recs = build_recommendations_graph(db)
    ceo = build_ceo_graph(db, llm)

    def pick(*keys):
        return lambda state: {k: state.get(k) for k in keys}

    dispatch: dict[str, Callable[[dict], dict]] = {
        "moderate_message": lambda p: pick("outcome", "verdict")(message.invoke({"message_id": int(p["message_id"])})),
        "moderate_report": lambda p: pick("outcome", "assessment")(report.invoke({"report_id": p["report_id"]})),
        "fraud_sweep": lambda p: pick("proposals")(fraud.invoke({"user_ids": None})),
        "fraud_review": lambda p: pick("proposals")(fraud.invoke({"user_ids": p.get("user_ids")})),
        "support_ticket": lambda p: pick("outcome")(support.invoke({"ticket_id": p["ticket_id"]})),
        "creator_assist": lambda p: pick("coaching")(creator.invoke({"stream_id": p["stream_id"]})),
        "translate_message": lambda p: pick("text")(translation.invoke({"message_id": int(p["message_id"]), "language": p["language"]})),
        "recommendations": lambda p: pick("written")(recs.invoke({})),
        "ceo_briefing": lambda p: pick("report_id", "briefing")(ceo.invoke({})),
    }
    if media is not None:
        dispatch["media_process"] = lambda p: process_media(db, media.storage, media.tools, p["asset_id"], preset=media.preset)
        if media.transcriber is not None:
            transcriber = media.transcriber
            dispatch["media_subtitles"] = lambda p: generate_subtitles(db, media.storage, media.tools, transcriber, llm, p["asset_id"])
    return dispatch


# Called once a job has used up its retries, so the user-visible record doesn't stay stuck.
FINAL_FAILURE: dict[str, Callable[[Database, dict, str], None]] = {
    "media_process": lambda db, p, err: db.run("select public.internal_media_failed(%s, %s)", (p["asset_id"], err[:300])),
    "media_subtitles": lambda db, p, err: db.run("select public.internal_media_subtitles(%s, null, true)", (p["asset_id"],)),
}


def queue_kinds(dispatch: dict, queues: str) -> list[str]:
    """Job kinds this replica claims (never a kind it has no handler for)."""
    if queues == "media":
        return [k for k in dispatch if k in MEDIA_KINDS]
    if queues == "ai":
        return [k for k in dispatch if k not in MEDIA_KINDS]
    return list(dispatch)


class Worker:
    def __init__(self, settings: Settings, db: Database, llm: LLM, media: MediaContext | None = None,
                 search: SearchIndex | None = None):
        self.settings = settings
        self.db = db
        self.search = search
        self.dispatch = build_dispatch(db, llm, media)
        self.kinds = queue_kinds(self.dispatch, settings.queues)
        self.stop = threading.Event()
        self.slots = threading.Semaphore(settings.concurrency)
        self.ai_day: str | None = None
        self.ai_started = 0
        self.pool = ThreadPoolExecutor(max_workers=settings.concurrency, thread_name_prefix="agent")

    # Jobs ---------------------------------------------------------------------

    def process(self, job: dict) -> None:
        started = time.monotonic()
        try:
            handler = self.dispatch.get(job["kind"])
            if handler is None:
                raise ValueError(f"no handler for {job['kind']}")
            result = handler(job["payload"])
            self.db.complete_job(job["id"], result)
            log.info("job %s %s done in %.1fs", job["id"], job["kind"], time.monotonic() - started)
        except LLMRefusal as exc:
            # Not retryable; leave it for humans.
            self.db.fail_job(job["id"], f"refusal: {exc}", self.settings.max_attempts, self.settings.max_attempts)
            log.warning("job %s %s refused", job["id"], job["kind"])
        except Exception as exc:  # noqa: BLE001 - one bad job must not kill the worker
            error = f"{type(exc).__name__}: {exc}"
            if self.db.fail_job(job["id"], error, job["attempts"], self.settings.max_attempts) and job["kind"] in FINAL_FAILURE:
                try:
                    FINAL_FAILURE[job["kind"]](self.db, job["payload"], error)
                except Exception:  # noqa: BLE001
                    log.exception("final-failure hook for job %s failed", job["id"])
            log.exception("job %s %s failed (attempt %s)", job["id"], job["kind"], job["attempts"])
        finally:
            self.slots.release()

    def claimable_kinds(self, now: datetime | None = None) -> list[str]:
        """This replica's job kinds, minus AI kinds once today's AI budget is used up."""
        day = f"{(now or datetime.now(timezone.utc)):%Y%m%d}"
        if day != self.ai_day:
            self.ai_day, self.ai_started = day, 0
        if self.settings.daily_ai_jobs and self.ai_started >= self.settings.daily_ai_jobs:
            return [k for k in self.kinds if k in MEDIA_KINDS]
        return self.kinds

    def drain_once(self) -> int:
        """Claims and starts as many jobs as there are free slots. Returns how many started."""
        started = 0
        while not self.stop.is_set() and self.slots.acquire(blocking=False):
            kinds = self.claimable_kinds()
            job = self.db.claim_job(kinds) if kinds else None
            if job is None:
                self.slots.release()
                if kinds != self.kinds and self.ai_started == self.settings.daily_ai_jobs:
                    log.warning("daily AI job limit (%s) reached; AI jobs wait until tomorrow (UTC)", self.settings.daily_ai_jobs)
                break
            if job["kind"] not in MEDIA_KINDS:
                self.ai_started += 1
            self.pool.submit(self.process, job)
            started += 1
        return started

    # Schedules & approvals ------------------------------------------------------

    def schedule(self, now: datetime | None = None) -> None:
        """Enqueues periodic jobs; the dedupe key per time bucket makes this safe across replicas."""
        now = now or datetime.now(timezone.utc)
        minute_of_day = now.hour * 60 + now.minute
        for kind, every in (
            ("ceo_briefing", self.settings.ceo_every_min),
            ("fraud_sweep", self.settings.fraud_every_min),
            ("recommendations", self.settings.recs_every_min),
        ):
            bucket = minute_of_day // max(every, 1)
            self.db.enqueue(kind, {}, f"{kind}:{now:%Y%m%d}:{bucket}")

    def execute_approved_actions(self) -> None:
        for row in self.db.all("select id from public.ai_actions where status = 'approved' order by id limit 20"):
            try:
                self.db.run("select public.internal_execute_ai_action(%s)", (row["id"],))
                log.info("executed approved ai_action %s", row["id"])
            except Exception:  # noqa: BLE001
                log.exception("ai_action %s failed", row["id"])
                self.db.run("update public.ai_actions set status = 'failed', updated_at = now() where id = %s", (row["id"],))

    def finalize_events(self) -> None:
        """Engagement events that have ended: snapshot leaderboards and notify winners."""
        row = self.db.one("select public.internal_finalize_due_events() as n")
        if row and row["n"]:
            log.info("finalized %s events", row["n"])

    def sync_search(self) -> None:
        """Smart search: live rooms → Pinecone (only when PINECONE_API_KEY is set)."""
        if self.search is None:
            return
        try:
            sync_live_rooms(self.db, self.search)
        except Exception:  # noqa: BLE001 - search is a nice-to-have; never stop the worker
            log.exception("search sync failed")

    # Main loop ------------------------------------------------------------------

    def run(self) -> None:
        log.info("worker started (queues=%s, concurrency=%s)", self.settings.queues, self.settings.concurrency)
        last_housekeeping = 0.0
        last_search_sync = 0.0
        while not self.stop.is_set():
            try:
                if self.settings.queues != "media" and time.monotonic() - last_search_sync > 60:
                    self.sync_search()
                    last_search_sync = time.monotonic()
                if time.monotonic() - last_housekeeping > 30:
                    requeued = self.db.requeue_stale()
                    if requeued:
                        log.warning("requeued %s stale jobs", requeued)
                    if self.settings.queues != "media":
                        self.schedule()
                        self.execute_approved_actions()
                        self.finalize_events()
                    last_housekeeping = time.monotonic()
                if self.drain_once() == 0:
                    self.stop.wait(self.settings.poll_interval_s)
            except Exception:  # noqa: BLE001 - e.g. DB restarts; back off and continue
                log.exception("worker loop error")
                self.stop.wait(5)
        log.info("shutting down; waiting for running jobs")
        self.pool.shutdown(wait=True)


def load_transcriber(model_size: str) -> Transcriber | None:
    try:
        from .media.subtitles import WhisperTranscriber
        return WhisperTranscriber(model_size)
    except ImportError:
        log.warning("faster-whisper not installed: subtitle jobs stay queued (pip install '.[subtitles]')")
        return None


def media_storage(settings: Settings) -> Storage:
    """Supabase Storage for everything, or, with the R2 keys set, R2 for the `media` bucket."""
    supabase = SupabaseStorage(settings.supabase_url, settings.supabase_service_key)
    if settings.r2_account_id and settings.r2_access_key_id and settings.r2_secret_access_key:
        log.info("media output goes to Cloudflare R2 bucket %s", settings.r2_bucket)
        r2 = R2Storage(settings.r2_account_id, settings.r2_access_key_id, settings.r2_secret_access_key, settings.r2_bucket)
        return RoutedStorage(supabase, {OUTPUT_BUCKET: r2})
    return supabase


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    settings = Settings()
    db = Database(settings.database_url, max_size=settings.concurrency + 2)
    media = None
    if settings.queues in ("all", "media") and settings.supabase_url and settings.supabase_service_key:
        media = MediaContext(media_storage(settings), FFmpegTools(), settings.media_preset,
                             load_transcriber(settings.subtitles_model))
    elif settings.queues == "media":
        raise SystemExit("WORKER_QUEUES=media needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY")
    search = PineconeIndex(settings.pinecone_api_key, settings.pinecone_index, settings.pinecone_model) if settings.pinecone_api_key else None
    worker = Worker(settings, db, ClaudeLLM(settings.model_for), media, search)
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, lambda *_: worker.stop.set())
    try:
        worker.run()
    finally:
        db.close()


if __name__ == "__main__":
    main()
