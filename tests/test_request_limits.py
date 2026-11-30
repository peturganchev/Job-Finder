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

    monkeypatch.setattr(search, "_load_user_settings", lambda *a: {"max_jobs_per_source": 40, "sources": ["jobs_bg"], "keywords": ["Python"]})
    monkeypatch.setattr(search, "get_repository", lambda **kw: FakeRepo())
    assert search.SearchRequest().max_jobs is None
    search.execute_search_job("t-max", search.SearchRequest(), TEST_USER["id"], None)
    assert FakeRepo.limit == 80  # max_jobs * 2


def test_search_without_keywords_fails_instead_of_using_defaults(monkeypatch):
    called = []
    monkeypatch.setattr(search, "_load_user_settings", lambda *a: {"sources": ["jobs_bg"]})
    monkeypatch.setattr(search, "get_repository", lambda **kw: called.append(1) or object())
    updates = []
    monkeypatch.setattr(search, "_update_task", lambda task_id, **kw: updates.append(kw))
    search.execute_search_job("t-nokw", search.SearchRequest(), TEST_USER["id"], None)
    assert any(u.get("status_str") == "failed" for u in updates)


def test_oversized_body_rejected_by_content_length():
    from src.api.main import MAX_REQUEST_BYTES

    res = client.post("/api/settings", content=b"x" * (MAX_REQUEST_BYTES + 1), headers={"content-type": "application/json", "origin": "https://job-finder.archevyn.dev"})
    assert res.status_code == 413
    assert res.headers.get("access-control-allow-origin")


def test_oversized_chunked_body_not_fully_read():
    from src.api.main import MAX_REQUEST_BYTES

    sent = 0

    def chunks():
        nonlocal sent
        for _ in range(MAX_REQUEST_BYTES // 65536 + 50):
            sent += 65536
            yield b"x" * 65536

    res = client.post("/api/settings", content=chunks(), headers={"content-type": "application/json", "origin": "https://job-finder.archevyn.dev"})
    assert res.status_code == 413
    assert res.headers.get("access-control-allow-origin")
    assert sent < MAX_REQUEST_BYTES * 2


def test_background_search_drops_user_jwt_with_service_role(monkeypatch):
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service")
    seen = {}
    monkeypatch.setattr(search, "_update_task", lambda *a, **kw: search.TASK_REGISTRY.setdefault(a[0] if a else kw["task_id"], {"logs": [], "created_at": "x", "updated_at": "x"}))
    monkeypatch.setattr(search, "execute_search_job", lambda **kw: seen.update(kw))
    app.dependency_overrides[get_current_user_required] = lambda: {**TEST_USER, "access_token": "user-jwt"}
    assert client.post("/api/search/start", json={}).status_code == 200
    assert seen["access_token"] is None and seen["user_id"] == TEST_USER["id"]


def test_settings_read_via_service_role_scoped_to_user(monkeypatch):
    from src.api import dependencies

    calls = []

    class Query:
        def __init__(self):
            self.data = [{"user_id": TEST_USER["id"], "gemini_api_key": "AIzaSyABCDEFGHIJ1234"}]

        def __getattr__(self, name):
            def step(*args, **kwargs):
                calls.append((name, args))
                return self
            return step

    class Client:
        def table(self, name):
            calls.append(("table", (name,)))
            return Query()

    monkeypatch.setattr(dependencies, "get_service_role_client", lambda: Client())
    monkeypatch.setattr("src.api.routers.settings.get_available_gemini_models", lambda key: [])
    res = client.get("/api/settings")
    assert res.status_code == 200
    assert res.json()["gemini_api_key_masked"] == "AIzaSy...1234"
    assert ("eq", ("user_id", TEST_USER["id"])) in calls


def test_finished_tasks_evicted_and_logs_capped(monkeypatch):
    search._update_task("old", status_str="completed")
    search.TASK_REGISTRY["old"]["updated_at"] = "2000-01-01T00:00:00"
    for i in range(search.MAX_TASK_LOGS + 50):
        search._update_task("busy", log_msg=f"line {i}")
    assert len(search.TASK_REGISTRY["busy"]["logs"]) == search.MAX_TASK_LOGS
    monkeypatch.setattr(search, "execute_search_job", lambda **kwargs: None)
    assert client.post("/api/search/start", json={}).status_code == 200
    assert "old" not in search.TASK_REGISTRY


def test_waitlist_approve_unknown_id_is_404(monkeypatch):
    from src.api.routers import waitlist

    class Q:
        data = []

        def __getattr__(self, name):
            return lambda *a, **kw: self

    class DB:
        def table(self, name):
            return Q()

    monkeypatch.setattr(waitlist, "get_service_role_client", lambda: DB())
    app.dependency_overrides[get_current_user_required] = lambda: {**TEST_USER, "role": "admin"}
    sent = []
    monkeypatch.setattr(waitlist, "_send_approval_email", lambda *a: sent.append(a) or True)
    res = client.post("/api/waitlist/approve", json={"id": "nope", "email": "victim@example.com"})
    assert res.status_code == 404 and not sent


def test_rate_limit_returns_429_marked_for_frontend():
    from src.api import rate_limit as rl

    rl._HITS.clear()
    codes = [client.get("/api/waitlist/check/a@example.com").status_code for _ in range(11)]
    assert codes[-1] == 429 and 429 not in codes[:10]
    res = client.get("/api/waitlist/check/a@example.com")
    assert res.headers.get("x-rate-limited") == "1" and res.headers.get("retry-after")
    rl._HITS.clear()


def test_waitlist_admin_requires_role_not_email(monkeypatch):
    from src.api.routers import waitlist

    monkeypatch.setattr(waitlist, "get_service_role_client", lambda: object())
    app.dependency_overrides[get_current_user_required] = lambda: {**TEST_USER, "email": "peturganchev93@gmail.com"}
    assert client.post("/api/waitlist/approve", json={"id": "x"}).status_code == 403
    assert client.get("/api/waitlist/requests").status_code == 403


def test_cv_parse_passes_configured_model_and_sets_timeout(monkeypatch):
    from types import SimpleNamespace
    from src.api.dependencies import get_analyzer
    from src.api.routers import cv as cv_router
    from src.intelligence import cv_parser

    captured = {}

    class FakeExtractor:
        def __init__(self, api_key, model_name=None):
            captured["api_key"] = api_key
            captured["model_name"] = model_name

        def parse_cv(self, raw_text, lang="en"):
            return {"name": "Petur", "current_skills": ["Python"], "experience_years": 8}

    monkeypatch.setattr(cv_router, "CVAIExtractor", FakeExtractor)
    app.dependency_overrides[get_analyzer] = lambda: SimpleNamespace(
        api_key="AIza-fake-key", model_name="gemini-2.5-flash"
    )
    res = client.post("/api/cv/parse", data={"text": "Petur Ganchev Python 8 years"})
    assert res.status_code == 200
    assert captured == {"api_key": "AIza-fake-key", "model_name": "gemini-2.5-flash"}

    client_kwargs = {}
    monkeypatch.setattr(cv_parser.genai, "Client", lambda **kw: client_kwargs.update(kw) or object())
    cv_parser.CVAIExtractor(api_key="AIza-fake-key", model_name="gemini-2.5-flash")
    assert client_kwargs["http_options"].timeout == cv_parser.CV_REQUEST_TIMEOUT_MS
