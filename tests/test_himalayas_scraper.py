import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import httpx
import pytest

from src.scrapers.himalayas import HimalayasScraper


def make_job(n, **over):
    base = {
        "title": f"Python Dev {n}",
        "companyName": "Acme",
        "description": "<p>Hello</p><ul><li>One</li></ul>",
        "minSalary": 50000,
        "maxSalary": 70000,
        "currency": "EUR",
        "salaryPeriod": "annual",
        "locationRestrictions": ["Bulgaria", "Germany", "France", "Spain"],
        "pubDate": "1767225600",
        "applicationLink": f"https://himalayas.app/companies/acme/jobs/python-dev-{n}",
        "guid": f"https://himalayas.app/companies/acme/jobs/python-dev-{n}",
    }
    base.update(over)
    return base


@pytest.fixture
def scraper(monkeypatch):
    monkeypatch.delenv("HIMALAYAS_API_KEY", raising=False)
    s = HimalayasScraper()
    s._base_blacklist_titles = []
    s.blacklist_companies = []
    return s


def serve(scraper, handler):
    scraper.client = httpx.Client(transport=httpx.MockTransport(handler))


def pager(pages):
    def handler(request):
        p = int(request.url.params["page"])
        assert request.url.params["country"] == "BG"
        return httpx.Response(200, json={"jobs": pages.get(p, []), "totalCount": 99})
    return handler


def test_mapping(scraper):
    serve(scraper, pager({1: [make_job(1)]}))
    (job,) = scraper.search(["python"], 10)
    assert job.source == "himalayas"
    assert job.url == "https://himalayas.app/companies/acme/jobs/python-dev-1"
    assert job.job_id == "python-dev-1"
    assert job.company == "Acme"
    assert job.location == "Remote · Bulgaria + още 3 държави"
    assert job.description == "Hello\nOne"
    assert job.salary == "50 000–70 000 EUR / annual"
    assert job.posted_date == "2026-01-01"
    assert job.search_keyword == "python"


def test_no_salary_and_worldwide(scraper):
    serve(scraper, pager({1: [make_job(1, minSalary=None, maxSalary=None, locationRestrictions=[])]}))
    (job,) = scraper.search(["python"], 10)
    assert job.salary is None
    assert job.location == "Remote · Worldwide"


def test_blacklist(scraper):
    scraper._base_blacklist_titles = ["dev 1"]
    serve(scraper, pager({1: [make_job(1), make_job(2)]}))
    assert [j.job_id for j in scraper.search(["python"], 10)] == ["python-dev-2"]


def test_dedupe_across_keywords(scraper):
    serve(scraper, pager({1: [make_job(1)]}))
    assert len(scraper.search(["a", "b"], 10)) == 1


def test_max_jobs_and_page_cap(scraper):
    calls = []

    def handler(request):
        calls.append(int(request.url.params["page"]))
        p = calls[-1]
        return httpx.Response(200, json={"jobs": [make_job(p * 100 + i) for i in range(20)]})

    serve(scraper, handler)
    assert len(scraper.search(["python"], 25)) == 25
    calls.clear()
    assert len(scraper.search(["python"], 500)) == 60
    assert calls == [1, 2, 3]


def test_foreign_url_dropped(scraper):
    bad = make_job(1, applicationLink="https://evil.com/x", guid="https://evil.com/x")
    serve(scraper, pager({1: [bad, make_job(2)]}))
    assert [j.job_id for j in scraper.search(["python"], 10)] == ["python-dev-2"]


def test_external_application_link_falls_back_to_guid(scraper):
    ats = make_job(
        1,
        applicationLink="https://boards.greenhouse.io/acme/jobs/12345",
        guid="https://himalayas.app/companies/acme/jobs/python-dev-1",
    )
    empty_app = make_job(
        2,
        applicationLink="",
        guid="https://himalayas.app/companies/acme/jobs/python-dev-2",
    )
    both_foreign = make_job(
        3,
        applicationLink="https://boards.greenhouse.io/acme/jobs/999",
        guid="https://evil.com/jobs/999",
    )
    serve(scraper, pager({1: [ats, empty_app, both_foreign]}))
    jobs = scraper.search(["python"], 10)
    assert [j.url for j in jobs] == [
        "https://himalayas.app/companies/acme/jobs/python-dev-1",
        "https://himalayas.app/companies/acme/jobs/python-dev-2",
    ]


def test_http_error_continues(scraper):
    def handler(request):
        if request.url.params["q"] == "bad":
            return httpx.Response(500)
        return httpx.Response(200, json={"jobs": [make_job(1)]})

    serve(scraper, handler)
    assert len(scraper.search(["bad", "good"], 10)) == 1


def test_extract_details_empty(scraper):
    assert scraper.extract_job_details("https://himalayas.app/x") == {}
