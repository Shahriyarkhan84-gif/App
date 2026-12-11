"""R2 media storage: AWS SigV4 signing (checked against AWS's published S3 example) and the
routing that sends only the viewer-facing `media` bucket to R2."""

from __future__ import annotations

import datetime
import pathlib

import httpx

from zynalive_agents.config import Settings
from zynalive_agents.media.storage import EMPTY_SHA256, LocalStorage, R2Storage, RoutedStorage, SupabaseStorage, sigv4_headers
from zynalive_agents.worker import media_storage

AWS_KEY, AWS_SECRET = "AKIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"


def test_sigv4_matches_aws_s3_get_object_example():
    # docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html, "GET Object" example.
    h = sigv4_headers("GET", "examplebucket.s3.amazonaws.com", "/test.txt", {"Range": "bytes=0-9"}, EMPTY_SHA256,
                      AWS_KEY, AWS_SECRET, "us-east-1", datetime.datetime(2013, 5, 24, tzinfo=datetime.timezone.utc))
    assert h["Authorization"] == (
        "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, "
        "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, "
        "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"
    )
    assert h["x-amz-date"] == "20130524T000000Z"


def test_r2_upload_and_download_send_signed_path_style_requests(tmp_path: pathlib.Path):
    seen: list[httpx.Request] = []

    def handle(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        return httpx.Response(200, content=b"segment") if req.method == "GET" else httpx.Response(200)

    r2 = R2Storage("acct123", "key", "secret", "zynalive-media")
    r2._client = httpx.Client(transport=httpx.MockTransport(handle))
    src = tmp_path / "master.m3u8"
    src.write_text("#EXTM3U\n")
    r2.upload("media", "asset 1/master.m3u8", src)
    r2.download("media", "asset 1/seg.m4s", tmp_path / "out.m4s")

    put, get = seen
    assert put.method == "PUT" and str(put.url) == "https://acct123.r2.cloudflarestorage.com/zynalive-media/asset%201/master.m3u8"
    assert put.headers["content-type"] == "application/vnd.apple.mpegurl" and put.headers["cache-control"] == "max-age=60"
    assert put.headers["authorization"].startswith("AWS4-HMAC-SHA256 Credential=key/") and "/auto/s3/aws4_request" in put.headers["authorization"]
    assert put.headers["x-amz-content-sha256"] != EMPTY_SHA256 and put.read() == b"#EXTM3U\n"
    assert get.method == "GET" and get.headers["x-amz-content-sha256"] == EMPTY_SHA256
    assert (tmp_path / "out.m4s").read_bytes() == b"segment"


def test_routed_storage_sends_only_media_to_r2(tmp_path: pathlib.Path):
    supabase, r2 = LocalStorage(tmp_path / "supabase"), LocalStorage(tmp_path / "r2")
    store = RoutedStorage(supabase, {"media": r2})
    f = tmp_path / "x.ts"
    f.write_bytes(b"x")
    store.upload("media", "a/x.ts", f)
    store.upload("uploads", "a/x.ts", f)
    assert (tmp_path / "r2/media/a/x.ts").exists() and not (tmp_path / "supabase/media/a/x.ts").exists()
    assert (tmp_path / "supabase/uploads/a/x.ts").exists()


def test_worker_uses_r2_only_when_all_keys_are_set(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://unused")
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service")
    for name in ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"):
        monkeypatch.delenv(name, raising=False)
    assert isinstance(media_storage(Settings()), SupabaseStorage)
    monkeypatch.setenv("R2_ACCOUNT_ID", "acct")
    monkeypatch.setenv("R2_ACCESS_KEY_ID", "key")
    assert isinstance(media_storage(Settings()), SupabaseStorage)
    monkeypatch.setenv("R2_SECRET_ACCESS_KEY", "secret")
    assert isinstance(media_storage(Settings()), RoutedStorage)
