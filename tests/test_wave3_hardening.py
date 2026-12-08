import pytest
from fastapi import HTTPException

from src.scrapers.dev_bg import safe_job_url


def test_safe_job_url_accepts_own_host():
    assert safe_job_url("/company/jobads/x/", "https://dev.bg/", "dev.bg") == "https://dev.bg/company/jobs/x/".replace("jobs", "jobads")
    assert safe_job_url("https://www.dev.bg/a", "https://dev.bg/", "dev.bg") == "https://www.dev.bg/a"


@pytest.mark.parametrize("href", [
    "https://evil.com/x", "http://169.254.169.254/", "https://dev.bg.evil.com/x",
    "javascript:alert(1)", "file:///etc/passwd", "//evil.com/x", "https://evildev.bg/x",
])
def test_safe_job_url_rejects_foreign(href):
    assert safe_job_url(href, "https://dev.bg/", "dev.bg") is None


def test_ingest_secret_non_ascii_gives_401(monkeypatch):
    from src.api.dependencies import verify_ingest_secret
    monkeypatch.setenv("INGEST_SECRET", "secret")
    with pytest.raises(HTTPException) as e:
        verify_ingest_secret("пароль")
    assert e.value.status_code == 401
    assert verify_ingest_secret("secret") is True


def test_search_jobs_bg_sanitizes_keywords():
    from src.database.supabase_repo import SupabaseRepository
    captured = {}

    class Q:
        def __getattr__(self, n):
            def f(*a, **k):
                if n == "or_":
                    captured["or"] = a[0]
                return self
            return f

        def execute(self):
            class R:
                data = []
            return R()

    class C:
        def table(self, _):
            return Q()

    repo = SupabaseRepository.__new__(SupabaseRepository)
    repo.client = C()
    repo.search_jobs_bg(keywords=["a),(b.c", "C++ Разработчик", "().,"])
    f = captured["or"]
    assert "title.wfts.ab.c" in f and "wfts..," not in f and "C++ Разработчик" in f
    assert "(" not in f and ")" not in f and f.count(".wfts.") == 4


def test_safe_job_url_rejects_browser_confusable_hosts():
    from src.scrapers.dev_bg import safe_job_url

    for href in ("https://evil.com\\@dev.bg/a", "https://user@dev.bg/a", "https://dev.bg:22/a"):
        assert safe_job_url(href, "https://dev.bg/", "dev.bg") is None
    assert safe_job_url("/company/jobads/1", "https://dev.bg/", "dev.bg") == "https://dev.bg/company/jobads/1"


def test_settings_preserves_himalayas_in_active_sources(monkeypatch):
    from fastapi.testclient import TestClient
    from src.api.dependencies import get_current_user_required
    from src.api.main import app

    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_ANON_KEY", raising=False)
    monkeypatch.delenv("SUPABASE_KEY", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    monkeypatch.setattr("src.api.routers.settings.get_available_gemini_models", lambda key: [])

    app.dependency_overrides[get_current_user_required] = lambda: {
        "id": "00000000-0000-0000-0000-000000000099",
        "email": "settings@example.com",
        "access_token": None,
    }
    try:
        res = TestClient(app).get("/api/settings")
        assert res.status_code == 200
        assert "himalayas" in res.json()["active_sources"]
    finally:
        app.dependency_overrides.clear()


def test_rate_limit_client_ip_respects_proxy_secret(monkeypatch):
    from types import SimpleNamespace
    from src.api.rate_limit import client_ip

    def make_req(headers, host="10.0.0.5"):
        return SimpleNamespace(
            headers={k.lower(): v for k, v in headers.items()},
            client=SimpleNamespace(host=host),
        )

    # Without PROXY_SECRET, X-Client-IP is trusted (backward compatible)
    monkeypatch.delenv("PROXY_SECRET", raising=False)
    assert client_ip(make_req({"X-Client-IP": "198.51.100.7", "X-Forwarded-For": "203.0.113.1"})) == "198.51.100.7"

    # With PROXY_SECRET set, forged X-Client-IP without or with wrong secret is ignored
    monkeypatch.setenv("PROXY_SECRET", "top-secret-token")
    assert client_ip(make_req({"X-Client-IP": "198.51.100.7", "X-Forwarded-For": "203.0.113.1"})) == "203.0.113.1"
    assert client_ip(make_req({"X-Client-IP": "198.51.100.7", "X-Proxy-Secret": "wrong"})) == "10.0.0.5"
    assert client_ip(make_req({"X-Client-IP": "198.51.100.7", "X-Proxy-Secret": "невалиден"})) == "10.0.0.5"

    # With matching X-Proxy-Secret, X-Client-IP is trusted
    assert client_ip(make_req({
        "X-Client-IP": "198.51.100.7",
        "X-Forwarded-For": "203.0.113.1",
        "X-Proxy-Secret": "top-secret-token",
    })) == "198.51.100.7"


def test_update_cover_letter_omits_updated_at():
    from src.database.supabase_repo import SupabaseRepository

    captured = {}

    class Q:
        def upsert(self, payload, **kwargs):
            captured["payload"] = payload
            return self

        def execute(self):
            class R:
                data = [{"id": 1}]
            return R()

    class C:
        def table(self, _):
            return Q()

    repo = SupabaseRepository.__new__(SupabaseRepository)
    repo.client = C()
    repo.user_id = "user-123"
    assert repo.update_cover_letter("job-456", "Dear Hiring Manager,") is True
    assert "updated_at" not in captured["payload"]
    assert captured["payload"]["cover_letter"] == "Dear Hiring Manager,"


def test_search_enforces_user_blacklist_across_set_search_context_and_jobs_bg(monkeypatch):
    from src.api.routers import search as search_router
    from src.api.schemas import SearchRequest
    from src.database.models import ApplicationStatus, Job, JobSource
    from src.scrapers.base_scraper import BaseScraper

    added_titles = []

    class FakeRepo:
        def search_jobs_bg(self, keywords, limit=25):
            return [
                Job(job_id="1", title="Senior QA Engineer", company="Acme", location="Sofia", url="https://www.jobs.bg/job/1", source=JobSource.JOBS_BG, status=ApplicationStatus.NEW),
                Job(job_id="2", title="Junior QA Engineer", company="Acme", location="Sofia", url="https://www.jobs.bg/job/2", source=JobSource.JOBS_BG, status=ApplicationStatus.NEW),
            ]

        def user_has_job(self, url):
            return False

        def exists(self, url):
            return True

        def add_job(self, job):
            added_titles.append(job.title)
            return len(added_titles)

        def update_ai_analysis(self, **kw):
            return True

    class FakeRemoteScraper(BaseScraper):
        def __init__(self, page=None):
            super().__init__(page, name="himalayas")

        def search(self, keywords, max_jobs=25):
            self.set_search_context(keywords)  # recomputes blacklist_titles from _base_blacklist_titles!
            candidates = [
                ("Senior Product Manager", "CorpA", "https://himalayas.app/1"),
                ("Junior Product Manager", "CorpB", "https://himalayas.app/2"),
            ]
            return [
                Job(job_id=u[-1], title=t, company=c, location="Remote", url=u, source=JobSource.HIMALAYAS, status=ApplicationStatus.NEW)
                for t, c, u in candidates
                if not self.is_blacklisted(t, c)
            ]

        def extract_job_details(self, job_url):
            return {}

    monkeypatch.setattr(search_router, "get_repository", lambda **kw: FakeRepo())
    monkeypatch.setattr(search_router, "_load_user_settings", lambda uid, tok: {
        "blacklist_titles": ["Senior"],
        "blacklist_companies": [],
        "keywords": ["QA"],
    })
    monkeypatch.setattr(search_router, "HimalayasScraper", FakeRemoteScraper)
    monkeypatch.setattr(search_router, "get_supabase_client", lambda: None)

    req = SearchRequest(keywords=["QA"], sources=["jobs_bg", "himalayas"], max_jobs=10)
    search_router._run_search_job("t-bl-1", req, user_id="u1", access_token=None, language="en")

    assert added_titles == ["Junior QA Engineer", "Junior Product Manager"]


def test_update_ai_analysis_preserves_cover_letter_when_none(tmp_path):
    from src.database.models import Job
    from src.database.repository import JobRepository
    from src.database.supabase_repo import SupabaseRepository

    # SQLite JobRepository
    sqlite_repo = JobRepository(db_path=str(tmp_path / "jobs.db"))
    job_id = sqlite_repo.add_job(
        Job(
            job_id="j-cl-1",
            title="AI Engineer",
            company="Acme",
            location="Sofia",
            url="https://dev.bg/company/jobads/cl-1/",
            description="Python & LLMs",
            cover_letter="Existing tailored cover letter",
        )
    )
    assert job_id is not None
    assert sqlite_repo.update_ai_analysis(job_id, 88, "Strong match", ["Python"], ["Rust"], cover_letter=None) is True
    updated = sqlite_repo.get_job_by_id(job_id)
    assert updated is not None
    assert updated.match_score == 88
    assert updated.cover_letter == "Existing tailored cover letter"

    # SupabaseRepository
    captured = {}

    class Q:
        def upsert(self, payload, **kwargs):
            captured["payload"] = payload
            return self

        def execute(self):
            class R:
                data = [{"id": 1}]
            return R()

    class C:
        def table(self, _):
            return Q()

    sb_repo = SupabaseRepository.__new__(SupabaseRepository)
    sb_repo.client = C()
    sb_repo.user_id = "user-cl-1"
    assert sb_repo.update_ai_analysis("job-1", 91, "Great fit", ["Python"], [], cover_letter=None) is True
    assert "cover_letter" not in captured["payload"]


def test_update_settings_fallback_skips_upsert_when_select_fails(monkeypatch):
    from fastapi.testclient import TestClient
    from src.api.dependencies import get_current_user_required
    from src.api.main import app
    from src.api.routers import settings as settings_router

    upsert_calls = []

    class FakeTable:
        def upsert(self, payload, **kwargs):
            upsert_calls.append(payload)
            return self

        def select(self, *_args, **_kwargs):
            self._op = "select"
            return self

        def eq(self, *_args, **_kwargs):
            return self

        def limit(self, *_args, **_kwargs):
            return self

        def execute(self):
            if getattr(self, "_op", None) == "select":
                raise RuntimeError("transient read failure")
            raise RuntimeError("primary upsert column mismatch")

    class FakeClient:
        def table(self, _):
            return FakeTable()

    monkeypatch.setattr(settings_router, "get_user_settings_client", lambda _tok: FakeClient())
    app.dependency_overrides[get_current_user_required] = lambda: {
        "id": "00000000-0000-0000-0000-000000000088",
        "email": "settings-fb@example.com",
        "access_token": "tok",
    }
    try:
        res = TestClient(app).post("/api/settings", json={"theme": "light"})
        assert res.status_code == 500
        # Only the primary upsert was attempted; fallback upsert must NOT run with empty roadmap_progress.
        assert len(upsert_calls) == 1
        assert "roadmap_progress" not in upsert_calls[0]
    finally:
        app.dependency_overrides.clear()


def test_backfill_jobs_batch_filters_invalid_urls(monkeypatch):
    from fastapi.testclient import TestClient
    from src.api.main import app
    from src.api.routers import jobs as jobs_router

    monkeypatch.setenv("INGEST_SECRET", "batch-secret")
    upserted = []

    class FakeRepo:
        def upsert_jobs_bg(self, items):
            upserted.extend(items)
            return len(items)

    monkeypatch.setattr(jobs_router, "get_repository", lambda **kw: FakeRepo())
    payload = {
        "jobs": [
            {"job_id": "1", "title": "XSS", "company": "Bad", "url": "javascript:alert(1)"},
            {"job_id": "2", "title": "Phish", "company": "Evil", "url": "https://evil.com/x"},
            {"job_id": "3", "title": "Python Dev", "company": "Good", "url": "https://www.jobs.bg/job/12345"},
            {"job_id": "4", "title": "AI Dev", "company": "Good2", "url": "/job/67890"},
        ]
    }
    res = TestClient(app).post(
        "/api/jobs/backfill-batch",
        json=payload,
        headers={"X-Ingest-Secret": "batch-secret"},
    )
    assert res.status_code == 200
    assert res.json()["data"]["saved_count"] == 2
    assert [j["url"] for j in upserted] == [
        "https://www.jobs.bg/job/12345",
        "https://www.jobs.bg/job/67890",
    ]


def test_security_headers_on_health():
    from fastapi.testclient import TestClient
    from src.api.main import app

    res = TestClient(app).get("/api/health")
    assert res.status_code == 200
    assert res.headers.get("x-content-type-options") == "nosniff"
    assert res.headers.get("x-frame-options") == "DENY"
    assert res.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
    assert res.headers.get("cache-control") == "no-store"


def test_rate_limit_client_ip_ignores_forged_header_in_production_without_secret(monkeypatch):
    from types import SimpleNamespace
    from src.api.rate_limit import client_ip

    monkeypatch.delenv("PROXY_SECRET", raising=False)
    monkeypatch.setenv("RENDER", "true")
    req = SimpleNamespace(
        headers={"x-client-ip": "198.51.100.7", "x-forwarded-for": "203.0.113.1"},
        client=SimpleNamespace(host="10.0.0.5"),
    )
    assert client_ip(req) == "203.0.113.1"


def test_search_task_registry_uses_rlock_and_returns_log_copies(monkeypatch):
    import threading
    from fastapi.testclient import TestClient
    from src.api.dependencies import get_current_user_required
    from src.api.main import app
    from src.api.routers import search as search_router

    assert isinstance(search_router._START_LOCK, type(threading.RLock()))
    search_router.TASK_REGISTRY.clear()
    monkeypatch.setattr(search_router, "execute_search_job", lambda **kwargs: None)
    monkeypatch.setattr(search_router, "get_supabase_client", lambda: None)
    app.dependency_overrides[get_current_user_required] = lambda: {
        "id": "00000000-0000-0000-0000-000000000077",
        "email": "rlock@example.com",
        "access_token": None,
    }
    try:
        client = TestClient(app)
        start_res = client.post("/api/search/start", json={"keywords": ["Python"]})
        assert start_res.status_code == 200
        task_id = start_res.json()["task_id"]

        status_res = client.get(f"/api/search/status/{task_id}")
        assert status_res.status_code == 200
        assert status_res.json()["task_id"] == task_id

        list_res = client.get("/api/search/tasks")
        assert list_res.status_code == 200
        assert any(t["task_id"] == task_id for t in list_res.json()["tasks"])
    finally:
        app.dependency_overrides.clear()
        search_router.TASK_REGISTRY.clear()
