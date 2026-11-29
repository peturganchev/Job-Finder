import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest

from src.scrapers.remoteok import RemoteOKScraper


def item(i, location="Worldwide", position="Python Developer", tags=None, desc="<p>Build things</p>", lo=0, hi=0):
    return {
        "id": str(i), "slug": f"job-{i}", "position": position, "company": f"Co{i}",
        "location": location, "tags": tags or [], "description": desc,
        "salary_min": lo, "salary_max": hi, "date": "2026-11-20T10:00:00+00:00",
        "url": f"https://remoteOK.com/remote-jobs/job-{i}", "apply_url": "https://example.com/apply",
    }


class FakeResp:
    status_code = 200

    def __init__(self, data):
        self._d = data

    def json(self):
        return self._d


class FakeClient:
    def __init__(self, data=None, exc=None):
        self.data, self.exc, self.calls = data, exc, 0

    def get(self, url, **kw):
        self.calls += 1
        if self.exc:
            raise self.exc
        return FakeResp(self.data)


@pytest.fixture
def make():
    def _make(data=None, exc=None):
        s = RemoteOKScraper()
        s.blacklist_titles, s.blacklist_companies = [], []
        s._base_blacklist_titles = []
        s.client = FakeClient([{"legal": "ToS"}] + (data or []), exc)
        return s
    return _make


def test_skips_legal_and_maps_fields(make):
    jobs = make([item(1, lo=50000, hi=80000)]).search(["python"])
    assert len(jobs) == 1
    j = jobs[0]
    assert j.job_id == "1" and j.company == "Co1"
    assert j.url == "https://remoteok.com/remote-jobs/job-1"
    assert j.location == "Remote · Worldwide"
    assert j.posted_date == "2026-11-20"
    assert j.source == "remoteok" and j.search_keyword == "python"
    assert j.salary == "$50,000–$80,000 / год."
    assert j.description == "Build things"


def test_geo_filter(make):
    data = [item(1, "Europe"), item(2, ""), item(3, "Worldwide"), item(4, "US Only"),
            item(5, "UK Only"), item(6, "Latin America"), item(7, "EU / CET")]
    jobs = make(data).search(["python"])
    assert sorted(j.job_id for j in jobs) == ["1", "2", "3", "7"]
    assert next(j for j in jobs if j.job_id == "2").location == "Remote · Worldwide"


def test_keyword_matching(make):
    data = [
        item(1, position="Designer", tags=["python"]),
        item(2, position="Designer", desc="<b>We use Python</b>"),
        item(3, position="Designer"),
    ]
    assert sorted(j.job_id for j in make(data).search(["python"])) == ["1"]  # tags match; description-only mentions are ignored


def test_short_keyword_word_boundary(make):
    data = [
        item(1, position="Designer", desc="<p>maintain systems</p>"),
        item(2, position="AI Engineer"),
    ]
    assert [j.job_id for j in make(data).search(["AI"])] == ["2"]


def test_salary_formatting(make):
    data = [item(1, lo=0, hi=0), item(2, lo=40000, hi=0), item(3, lo=0, hi=90000)]
    by = {j.job_id: j.salary for j in make(data).search(["python"])}
    assert by == {"1": None, "2": "$40,000+ / год.", "3": None}


def test_single_http_call_and_dedupe(make):
    s = make([item(1, tags=["python", "django"])])
    jobs = s.search(["python", "django"])
    assert s.client.calls == 1
    assert len(jobs) == 1


def test_max_jobs(make):
    s = make([item(i) for i in range(1, 6)])
    assert len(s.search(["python"], max_jobs=2)) == 2


def test_error_returns_empty(make):
    s = make(exc=RuntimeError("boom"))
    assert s.search(["python"]) == []
    assert s.extract_job_details("x") == {}
