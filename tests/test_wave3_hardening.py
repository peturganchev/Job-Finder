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
