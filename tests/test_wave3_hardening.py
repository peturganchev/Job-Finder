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
