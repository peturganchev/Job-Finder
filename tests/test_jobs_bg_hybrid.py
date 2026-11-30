"""
Unit and Integration Tests for Jobs.bg Hybrid System.
Tests:
1. Email digest parsing (text/markdown and HTML).
2. /api/jobs/inbound-email endpoint.
3. Supabase/SQLite repository search_jobs_bg fallback.
"""
import pytest
from fastapi.testclient import TestClient
from src.api.main import app
from src.scrapers.email_digest_parser import JobsBgEmailParser

client = TestClient(app)


def test_email_digest_parser_text():
    sample_text = """
    [12.10.26★★★★★ Senior Software Engineer — .NET/Payments Platform](https://www.jobs.bg/job/8650961) София; Дистанционно интервю; Ниво Senior-level; Години опит от 3 до 10+
    .NET; SQL; Entity Framework; C#; Kubernetes; Azure; Grafana; RabbitMQ; Redis; NoSQL
    [EASY PAYMENT SERVICES OOD](https://www.jobs.bg/company/easypaymentservices)
    [12.10.26★★★★★ Оператор, въвеждане на данни](https://www.jobs.bg/job/8651662) София; Ниво Entry-level / Junior; Години опит от 0 до 0; Заплата 1000 EUR (Бруто)
    [ЖАР ЕООД](https://www.jobs.bg/company/162812)
    """

    parsed = JobsBgEmailParser.parse_markdown_or_text(sample_text)
    assert len(parsed) == 2

    job1 = parsed[0]
    assert "Senior Software Engineer" in job1["title"]
    assert job1["company"] == "EASY PAYMENT SERVICES OOD"
    assert "C#" in job1["skills"]
    assert job1["job_id"] == "8650961"

    job2 = parsed[1]
    assert "Оператор" in job2["title"]
    assert job2["company"] == "ЖАР ЕООД"
    assert "1000 EUR" in (job2["salary"] or "")


def test_inbound_email_requires_ingest_secret(monkeypatch):
    monkeypatch.setenv("INGEST_SECRET", "test-secret")
    payload = {
        "content": "[12.10.26★ AI Engineer](https://www.jobs.bg/job/9999999) София; Remote\nPython; PyTorch; LLM\n[AI Labs](https://www.jobs.bg/company/ailabs)",
        "format": "text"
    }
    response = client.post("/api/jobs/inbound-email", json=payload)
    assert response.status_code == 401


def test_inbound_email_endpoint(monkeypatch):
    monkeypatch.setenv("INGEST_SECRET", "test-secret")
    monkeypatch.setattr(
        "src.api.routers.jobs.batch_categorize_jobs",
        lambda jobs: [{**j, "category": "AI / ML"} for j in jobs],
    )

    class FakeRepo:
        def upsert_jobs_bg(self, items):
            return len(items)

    monkeypatch.setattr("src.api.routers.jobs.get_repository", lambda: FakeRepo())

    payload = {
        "content": "[12.10.26★ AI Engineer](https://www.jobs.bg/job/9999999) София; Remote\nPython; PyTorch; LLM\n[AI Labs](https://www.jobs.bg/company/ailabs)",
        "format": "text"
    }
    response = client.post(
        "/api/jobs/inbound-email",
        json=payload,
        headers={"X-Ingest-Secret": "test-secret"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True
    assert data["parsed_count"] == 1
    assert data["saved_count"] == 1
    assert len(data["sample_jobs"]) == 1
    assert data["sample_jobs"][0]["title"] == "AI Engineer"
    assert data["sample_jobs"][0]["company"] == "AI Labs"


def test_inbound_email_empty(monkeypatch):
    monkeypatch.setenv("INGEST_SECRET", "test-secret")
    payload = {
        "content": "Just a general text with no job links",
        "format": "text"
    }
    response = client.post(
        "/api/jobs/inbound-email",
        json=payload,
        headers={"X-Ingest-Secret": "test-secret"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is False
    assert data["parsed_count"] == 0


def test_parse_html_two_column_jobs_bg_layout():
    html = """
    <table>
      <tr>
        <td>
          <a href="https://www.jobs.bg/job/8681123">
            <div>27.11.26</div>
            <div><span>★★★★★</span>&nbsp;Senior Data Engineer</div>
          </a>
          <div>&nbsp;София; Възможност за работа от вкъщи; Ниво Senior-level; Години опит <b>от 5 до 8</b></div>
          <div style="margin-top: 10px;">Confluence; ETL; Python; SQL; Azure</div>
        </td>
        <td>
          <a href="https://www.jobs.bg/company/akkodis"><div>Akkodis Bulgaria EOOD</div></a>
        </td>
      </tr>
      <tr>
        <td>
          <a href="https://www.jobs.bg/job/8704172">
            <div>27.11.26</div>
            <div><span>★★★★★</span>&nbsp;Support Specialist</div>
          </a>
          <div>&nbsp;София; Заплата <b>от 1500 до 1700 EUR</b> (Бруто)</div>
        </td>
        <td>
          <a href="https://www.jobs.bg/company/bab-consult"><div>БАБ КОНСУЛТ ЕООД</div></a>
        </td>
      </tr>
      <tr>
        <td><a href="https://evil.com/jobs.bg/job/999"><div>27.11.26</div><div>Phishing</div></a></td>
        <td><a href="https://www.jobs.bg/company/evil"><div>Evil</div></a></td>
      </tr>
    </table>
    """
    parsed = JobsBgEmailParser.parse_html(html)
    assert len(parsed) == 2

    j1, j2 = parsed
    assert j1["job_id"] == "8681123"
    assert j1["title"] == "Senior Data Engineer"
    assert j1["company"] == "Akkodis Bulgaria EOOD"
    assert j1["posted_date"] == "2026-11-27"
    assert j1["location"] == "София / Хибридно"
    assert j1["skills"] == ["Confluence", "ETL", "Python", "SQL", "Azure"]

    assert j2["job_id"] == "8704172"
    assert j2["company"] == "БАБ КОНСУЛТ ЕООД"
    assert j2["salary"] == "от 1500 до 1700 EUR (Бруто)"


def test_inbound_email_eml_format(monkeypatch):
    monkeypatch.setenv("INGEST_SECRET", "test-secret")

    class FakeRepo:
        def upsert_jobs_bg(self, items):
            self.items = items
            return len(items)

    fake_repo = FakeRepo()
    monkeypatch.setattr("src.api.routers.jobs.get_repository", lambda: fake_repo)

    raw_eml = (
        'From: "jobs@jobs.bg" <jobs@jobs.bg>\r\n'
        'Subject: Jobs.bg Digest\r\n'
        'MIME-Version: 1.0\r\n'
        'Content-Type: multipart/alternative; boundary="bnd"\r\n'
        '\r\n'
        '--bnd\r\n'
        'Content-Type: text/html; charset="utf-8"\r\n'
        '\r\n'
        '<table><tr><td>'
        '<a href="https://www.jobs.bg/job/8709999"><div>28.11.26</div><div>★ AI Engineer</div></a>'
        '<div>София; Дистанционна работа; Заплата <b>5000 EUR</b></div>'
        '<div>Python; LangChain; RAG</div>'
        '</td><td><a href="https://www.jobs.bg/company/demo"><div>Demo AI OOD</div></a></td></tr></table>\r\n'
        '--bnd--\r\n'
    )
    resp = client.post(
        "/api/jobs/inbound-email",
        json={"content": raw_eml, "format": "eml"},
        headers={"X-Ingest-Secret": "test-secret"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["success"] is True
    assert data["parsed_count"] == 1
    assert fake_repo.items[0]["company"] == "Demo AI OOD"
    assert fake_repo.items[0]["location"] == "София / Remote"
    assert fake_repo.items[0]["posted_date"] == "2026-11-28"
    assert fake_repo.items[0]["category"] == "IT - AI & Machine Learning"
