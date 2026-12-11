"""Object storage for the media worker.

Production uses Supabase Storage's REST API with the service-role key (the
worker is the only writer of the public `media` bucket). With the R2 keys set,
`RoutedStorage` sends the `media` bucket (HLS renditions, thumbnails,
subtitles: the files viewers download) to Cloudflare R2 instead, which has no
egress fees; sources stay in Supabase's private `uploads` bucket. Tests use
`LocalStorage`, a directory per bucket.
"""

from __future__ import annotations

import datetime
import hashlib
import hmac
import mimetypes
import pathlib
import shutil
from typing import Protocol
from urllib.parse import quote

import httpx

mimetypes.add_type("application/vnd.apple.mpegurl", ".m3u8")
mimetypes.add_type("video/iso.segment", ".m4s")
mimetypes.add_type("text/vtt", ".vtt")


class Storage(Protocol):
    def download(self, bucket: str, name: str, dest: pathlib.Path) -> None: ...
    def upload(self, bucket: str, name: str, source: pathlib.Path) -> None: ...


def content_type(path: pathlib.Path) -> str:
    return mimetypes.guess_type(path.name)[0] or "application/octet-stream"


def cache_control(path: pathlib.Path) -> str:
    # Playlists can be rewritten (subtitles are added to master.m3u8 later); segments never change.
    return "max-age=60" if path.suffix == ".m3u8" else "max-age=31536000, immutable"


def upload_tree(storage: Storage, bucket: str, prefix: str, root: pathlib.Path) -> None:
    for f in sorted(p for p in root.rglob("*") if p.is_file()):
        storage.upload(bucket, f"{prefix}/{f.relative_to(root).as_posix()}", f)


class SupabaseStorage:
    def __init__(self, url: str, service_key: str, timeout_s: float = 300):
        self._base = url.rstrip("/") + "/storage/v1/object"
        self._client = httpx.Client(timeout=timeout_s, headers={"Authorization": f"Bearer {service_key}", "apikey": service_key})

    def download(self, bucket: str, name: str, dest: pathlib.Path) -> None:
        with self._client.stream("GET", f"{self._base}/authenticated/{bucket}/{name}") as r:
            r.raise_for_status()
            with dest.open("wb") as fh:
                for chunk in r.iter_bytes(1 << 20):
                    fh.write(chunk)

    def upload(self, bucket: str, name: str, source: pathlib.Path) -> None:
        with source.open("rb") as fh:
            r = self._client.post(
                f"{self._base}/{bucket}/{name}",
                content=fh,
                headers={"Content-Type": content_type(source), "x-upsert": "true", "Cache-Control": cache_control(source)},
            )
        r.raise_for_status()


EMPTY_SHA256 = hashlib.sha256(b"").hexdigest()


def _hmac(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode(), hashlib.sha256).digest()


def sigv4_headers(method: str, url_host: str, path: str, headers: dict[str, str], payload_hash: str,
                  access_key: str, secret_key: str, region: str, now: datetime.datetime,
                  service: str = "s3") -> dict[str, str]:
    """AWS Signature Version 4 for one S3 request (R2 speaks the S3 API). `path` is already
    URI-encoded; no query string. Returns the headers to send, Authorization included."""
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    day = amz_date[:8]
    signed = {k.lower(): v.strip() for k, v in headers.items()}
    signed.update({"host": url_host, "x-amz-content-sha256": payload_hash, "x-amz-date": amz_date})
    names = sorted(signed)
    canonical = "\n".join([method, path, "", *(f"{n}:{signed[n]}" for n in names), "", ";".join(names), payload_hash])
    scope = f"{day}/{region}/{service}/aws4_request"
    to_sign = "\n".join(["AWS4-HMAC-SHA256", amz_date, scope, hashlib.sha256(canonical.encode()).hexdigest()])
    key = _hmac(_hmac(_hmac(_hmac(f"AWS4{secret_key}".encode(), day), region), service), "aws4_request")
    signature = hmac.new(key, to_sign.encode(), hashlib.sha256).hexdigest()
    auth = f"AWS4-HMAC-SHA256 Credential={access_key}/{scope}, SignedHeaders={';'.join(names)}, Signature={signature}"
    return {**{k: v for k, v in signed.items() if k != "host"}, "Authorization": auth}


class R2Storage:
    """One Cloudflare R2 bucket through its S3 API (path-style, region `auto`). Keys and the
    account id are server-side only (worker environment)."""

    def __init__(self, account_id: str, access_key: str, secret_key: str, bucket: str, timeout_s: float = 300):
        self._host = f"{account_id}.r2.cloudflarestorage.com"
        self._bucket = bucket
        self._access, self._secret = access_key, secret_key
        self._client = httpx.Client(timeout=timeout_s)

    def _request(self, method: str, name: str, headers: dict[str, str], payload_hash: str, **kw):
        path = "/" + quote(f"{self._bucket}/{name}", safe="/-_.~")
        signed = sigv4_headers(method, self._host, path, headers, payload_hash, self._access, self._secret, "auto",
                               datetime.datetime.now(datetime.timezone.utc))
        return self._client.build_request(method, f"https://{self._host}{path}", headers=signed, **kw)

    def download(self, bucket: str, name: str, dest: pathlib.Path) -> None:
        r = self._client.send(self._request("GET", name, {}, EMPTY_SHA256), stream=True)
        try:
            r.raise_for_status()
            with dest.open("wb") as fh:
                for chunk in r.iter_bytes(1 << 20):
                    fh.write(chunk)
        finally:
            r.close()

    def upload(self, bucket: str, name: str, source: pathlib.Path) -> None:
        # Signed payload hash: one read to hash, one to send (files are segments of a few MB).
        digest = hashlib.sha256()
        with source.open("rb") as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b""):
                digest.update(chunk)
        headers = {"Content-Type": content_type(source), "Cache-Control": cache_control(source),
                   "Content-Length": str(source.stat().st_size)}
        with source.open("rb") as fh:
            r = self._client.send(self._request("PUT", name, headers, digest.hexdigest(), content=fh))
        r.raise_for_status()


class RoutedStorage:
    """Sends each bucket to its own store: `routes` by bucket name, `default` for the rest."""

    def __init__(self, default: Storage, routes: dict[str, Storage]):
        self._default, self._routes = default, routes

    def _for(self, bucket: str) -> Storage:
        return self._routes.get(bucket, self._default)

    def download(self, bucket: str, name: str, dest: pathlib.Path) -> None:
        self._for(bucket).download(bucket, name, dest)

    def upload(self, bucket: str, name: str, source: pathlib.Path) -> None:
        self._for(bucket).upload(bucket, name, source)


class LocalStorage:
    def __init__(self, root: pathlib.Path):
        self.root = root

    def download(self, bucket: str, name: str, dest: pathlib.Path) -> None:
        shutil.copyfile(self.root / bucket / name, dest)

    def upload(self, bucket: str, name: str, source: pathlib.Path) -> None:
        target = self.root / bucket / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
