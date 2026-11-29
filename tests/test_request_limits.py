import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest
from fastapi.testclient import TestClient

from src.api.dependencies import get_analyzer, get_current_user_required
from src.api.main import app
from src.api.routers import cv, search

client = TestClient(app)
TEST_USER = {"id": "00000000-0000-0000-0000-000000000002", "email": "limits@example.com", "access_token": None}


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    for var in ("SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_KEY", "SUPABASE_SERVICE_ROLE_KEY"):
        monkeypatch.delenv(var, raising=False)
    app.dependency_overrides[get_current_user_required] = lambda: TEST_USER
    app.dependency_overrides[get_analyzer] = lambda: None
    search.TASK_REGISTRY.clear()
    yield
    app.dependency_overrides.clear()
    search.TASK_REGISTRY.clear()


def test_second_search_rejected_while_first_active(monkeypatch):
    monkeypatch.setattr(search, "execute_search_job", lambda **kwargs: None)  # task stays "pending"
    assert client.post("/api/search/start", json={}).status_code == 200
    assert client.post("/api/search/start", json={}).status_code == 409


def test_crashed_search_ends_failed_and_unblocks(monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("scraper exploded")

    monkeypatch.setattr(search, "_run_search_job", boom)
    first = client.post("/api/search/start", json={})
    assert first.status_code == 200
    assert search.TASK_REGISTRY[first.json()["task_id"]]["status"] == "failed"
    monkeypatch.setattr(search, "execute_search_job", lambda **kwargs: None)
    assert client.post("/api/search/start", json={}).status_code == 200


def test_search_keywords_capped():
    req = search.SearchRequest(keywords=[f"k{i}" for i in range(30)] + ["x" * 200])
    assert len(req.keywords) == 20
    assert search.SearchRequest(keywords=["x" * 200, "  "]).keywords == ["x" * 80]


def test_stale_active_task_does_not_block(monkeypatch):
    monkeypatch.setattr(search, "execute_search_job", lambda **kwargs: None)
    first = client.post("/api/search/start", json={}).json()["task_id"]
    search.TASK_REGISTRY[first]["updated_at"] = "2000-01-01T00:00:00"
    assert client.post("/api/search/start", json={}).status_code == 200


def test_cv_rejects_non_pdf():
    res = client.post("/api/cv/parse", files={"file": ("cv.pdf", b"not a pdf", "application/pdf")})
    assert res.status_code == 400


def test_cv_rejects_oversized_upload():
    big = b"%PDF" + b"0" * cv.MAX_CV_BYTES
    res = client.post("/api/cv/parse", files={"file": ("cv.pdf", big, "application/pdf")})
    assert res.status_code == 413


def test_cv_text_capped():
    assert client.post("/api/cv/parse-text", json={"text": "a" * 50_001}).status_code == 422


def test_search_uses_saved_max_jobs_when_request_omits_it(monkeypatch):
    class FakeRepo:
        limit = None

        def search_jobs_bg(self, keywords, limit):
            FakeRepo.limit = limit
            return []

    monkeypatch.setattr(search, "_load_user_settings", lambda *a: {"max_jobs_per_source": 40, "sources": ["jobs_bg"]})
    monkeypatch.setattr(search, "get_repository", lambda **kw: FakeRepo())
    assert search.SearchRequest().max_jobs is None
    search.execute_search_job("t-max", search.SearchRequest(), TEST_USER["id"], None)
    assert FakeRepo.limit == 80  # max_jobs * 2
