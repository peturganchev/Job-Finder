import httpx

from src.database.models import JobSource
from src.scrapers import weworkremotely as wwr

P, D, R = wwr.FEEDS


def item(title, region, cat, desc, slug, pub="Wed, 11 Nov 2026 16:41:48 +0000"):
    return (
        f"<item><title>{title}</title><region>{region}</region><category>{cat}</category>"
        f"<description>&lt;p&gt;{desc}&lt;/p&gt;</description><pubDate>{pub}</pubDate>"
        f"<link>https://weworkremotely.com/remote-jobs/{slug}</link></item>"
    )


def rss(*items):
    return f"<?xml version='1.0'?><rss><channel>{''.join(items)}</channel></rss>".encode()


class FakeClient:
    def __init__(self, responses):
        self.responses = responses
        self.calls = []

    def get(self, url, **kw):
        self.calls.append(url)
        status, content = self.responses[url]
        return httpx.Response(status, content=content)


def make(monkeypatch, responses):
    s = wwr.WeWorkRemotelyScraper()
    s.client = FakeClient(responses)
    s.blacklist_titles = []
    s.blacklist_companies = []
    monkeypatch.setattr(s, "set_search_context", lambda kw, location=None: None)
    return s


def feeds(p=None, d=None, r=None):
    return {P: p or (200, rss()), D: d or (200, rss()), R: r or (200, rss())}


def test_split_region_mapping(monkeypatch):
    body = rss(
        item("Acme: Python Developer", "Anywhere in the World", "Back-End", "build", "a"),
        item("Python Wizard", "", "Back-End", "x", "b"),
        item("Foo: Python Dev", "USA Only", "Back-End", "x", "c"),
        item("Foo: Python Dev2", "Europe", "Back-End", "x", "d"),
        item("Foo: Python Dev3", "California", "Back-End", "x", "e"),
    )
    s = make(monkeypatch, feeds(p=(200, body)))
    by = {j.job_id: j for j in s.search(["python"])}
    assert set(by) == {"a", "b", "d"}
    assert by["a"].company == "Acme" and by["a"].title == "Python Developer"
    assert by["b"].company == "We Work Remotely"
    assert by["b"].location == "Remote · Worldwide"
    assert by["d"].location == "Remote · Europe"
    assert by["d"].posted_date == "2026-11-11"
    assert by["d"].source == JobSource.WEWORKREMOTELY


def test_short_keyword_boundary(monkeypatch):
    body = rss(
        item("A: Maintain systems", "Worldwide", "x", "we maintain things", "a"),
        item("B: AI Engineer", "Worldwide", "x", "x", "b"),
    )
    s = make(monkeypatch, feeds(p=(200, body)))
    assert [j.job_id for j in s.search(["AI"])] == ["b"]


def test_failing_feeds_dont_break_others_and_fetch_once(monkeypatch):
    s = make(monkeypatch, feeds(
        p=(200, rss(item("A: Python Dev", "Worldwide", "x", "x", "a"))),
        d=(500, b""),
        r=(200, b"<rss><nope"),
    ))
    assert len(s.search(["python", "dev"])) == 1
    assert len(s.client.calls) == 3


def test_dedupe_across_feeds_and_max_jobs(monkeypatch):
    a = item("A: Python Dev", "Worldwide", "x", "x", "a")
    b = item("B: Python Ops", "Worldwide", "x", "x", "b")
    s = make(monkeypatch, feeds(p=(200, rss(a)), d=(200, rss(a)), r=(200, rss(b))))
    assert len(s.search(["python", "dev"])) == 2
    s = make(monkeypatch, feeds(p=(200, rss(a, b))))
    assert len(s.search(["python"], max_jobs=1)) == 1


def test_salary_extraction_and_false_positive_guards(monkeypatch):
    body = rss(
        item("A: Python Dev", "Europe", "Back-End", "Base salary of $130,000 to $150,000.", "a"),
        item("B: Python Consultant", "Worldwide", "Back-End", "Compensation $150 per hour.", "b"),
        item("C: Python AI", "Europe", "Back-End", "We raised a $250M Series C and earned over $108 million.", "c"),
    )
    s = make(monkeypatch, feeds(p=(200, body)))
    by = {j.job_id: j for j in s.search(["python"])}
    assert by["a"].salary == "$130,000 - 150,000"
    assert by["b"].salary == "$150 / hour"
    assert by["c"].salary is None
