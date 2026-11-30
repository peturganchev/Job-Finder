import httpx
import pytest

from src.scrapers.linkedin import LinkedInScraper, _looks_like_salary


def test_rejects_non_salary_insight_text():
    for text in ["Full-time · Mid-Senior level", "Over 200 applicants", "5 days ago", "Remote"]:
        assert not _looks_like_salary(text)


def test_accepts_real_salaries():
    for text in ["$120,000/yr - $160,000/yr", "€60K – €80K", "3 000 - 4 500 BGN", "EUR 4000"]:
        assert _looks_like_salary(text)


@pytest.mark.parametrize("bad_url", [
    "https://evil.com/jobs/view/123",
    "http://169.254.169.254/latest/meta-data/",
    "https://linkedin.com.evil.com/jobs/view/123",
    "javascript:alert(1)",
    "",
])
def test_extract_job_details_rejects_non_linkedin_url_without_http(bad_url):
    scraper = LinkedInScraper()
    called = []

    def handler(request):
        called.append(str(request.url))
        return httpx.Response(200, text="<html></html>")

    scraper.client = httpx.Client(transport=httpx.MockTransport(handler))
    res = scraper.extract_job_details(bad_url)
    assert res == {"description": "", "posted_date": None, "salary": None}
    assert called == []


def test_search_rejects_foreign_urls(monkeypatch):
    monkeypatch.setattr("src.scrapers.linkedin.time.sleep", lambda _: None)
    html = """
    <ul>
      <li class="base-card">
        <h3 class="base-search-card__title">Senior Python Engineer</h3>
        <h4 class="base-search-card__subtitle">GoodCorp</h4>
        <a class="base-card__full-link" href="https://bg.linkedin.com/jobs/view/123456?trk=abc">link</a>
      </li>
      <li class="base-card">
        <h3 class="base-search-card__title">Evil Redirect Role</h3>
        <h4 class="base-search-card__subtitle">EvilCorp</h4>
        <a class="base-card__full-link" href="https://evil.com/jobs/view/999999">link</a>
      </li>
      <li class="base-card">
        <h3 class="base-search-card__title">SSRF Metadata Role</h3>
        <h4 class="base-search-card__subtitle">MetaCorp</h4>
        <a class="base-card__full-link" href="http://169.254.169.254/jobs/view/888888">link</a>
      </li>
    </ul>
    """
    scraper = LinkedInScraper()
    scraper._base_blacklist_titles = []
    scraper.blacklist_companies = []
    scraper.client = httpx.Client(transport=httpx.MockTransport(lambda req: httpx.Response(200, text=html)))
    jobs = scraper.search(["python"], max_jobs=10)
    assert [j.url for j in jobs] == ["https://bg.linkedin.com/jobs/view/123456"]
