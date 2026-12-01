import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.scrapers.euremotejobs import (
    EURemoteJobsScraper,
    _is_valid_job_permalink,
)


SEARCH_HTML_FIXTURE = """
<html><body>
  <article class="row post-34963 job_listing type-job_listing status-expired hentry">
    <h2 class="entry-title">
      <a href="https://euremotejobs.com/?post_type=job_listing&amp;p=34963">BI Analyst</a>
    </h2>
  </article>
  <article class="row post-99999 job_listing type-job_listing status-publish hentry">
    <h2 class="entry-title">
      <a href="https://euremotejobs.com/?post_type=job_listing&amp;p=99999">Broken Permalink Analyst</a>
    </h2>
  </article>
  <article class="row post-62322 job_listing type-job_listing status-publish hentry">
    <h2 class="entry-title">
      <a href="https://euremotejobs.com/job/bi-payment-fraud-analyst/">BI Payment &amp; Fraud Analyst</a>
    </h2>
  </article>
</body></html>
"""

DETAIL_HTML_FIXTURE = """
<html><head>
  <script type="application/ld+json">
    {"@context":"https://schema.org","@type":"JobPosting","title":"BI Payment & Fraud Analyst","hiringOrganization":{"@type":"Organization","name":"Patrianna"},"baseSalary":{"@type":"MonetaryAmount","currency":"EUR","value":{"@type":"QuantitativeValue","unitText":"YEAR","minValue":41300,"maxValue":52250}}}
  </script>
</head><body>
  <aside><div class="job_listing-company">Wrong Sidebar Company</div></aside>
  <div class="job_listing-description">About Patrianna. Strong SQL and BI skills. £1,000 learning budget each year.</div>
</body></html>
"""


def test_is_valid_job_permalink():
    assert _is_valid_job_permalink("https://euremotejobs.com/job/bi-payment-fraud-analyst/")
    assert not _is_valid_job_permalink("https://euremotejobs.com/?post_type=job_listing&p=34963")
    assert not _is_valid_job_permalink("https://euremotejobs.com/jobs/")


def test_search_skips_expired_and_query_permalinks():
    scraper = EURemoteJobsScraper()
    scraper.client = SimpleNamespace(
        get=lambda url: SimpleNamespace(status_code=200, text=SEARCH_HTML_FIXTURE, url=url)
    )
    jobs = scraper.search(["BI Analyst"], max_jobs=10)
    assert len(jobs) == 1
    assert jobs[0].title == "BI Payment & Fraud Analyst"
    assert jobs[0].url == "https://euremotejobs.com/job/bi-payment-fraud-analyst/"
    assert jobs[0].job_id == "bi-payment-fraud-analyst"


def test_extract_job_details_flags_redirect_to_jobs_index_as_expired():
    scraper = EURemoteJobsScraper()
    scraper.client = SimpleNamespace(
        get=lambda url: SimpleNamespace(
            status_code=200,
            text="<html><body>All jobs</body></html>",
            url="https://euremotejobs.com/jobs/",
        )
    )
    assert scraper.extract_job_details("https://euremotejobs.com/?post_type=job_listing&p=34963") == {
        "expired": True
    }


def test_extract_job_details_uses_json_ld_company_not_sidebar():
    scraper = EURemoteJobsScraper()
    scraper.client = SimpleNamespace(
        get=lambda url: SimpleNamespace(
            status_code=200,
            text=DETAIL_HTML_FIXTURE,
            url="https://euremotejobs.com/job/bi-payment-fraud-analyst/",
        )
    )
    details = scraper.extract_job_details("https://euremotejobs.com/job/bi-payment-fraud-analyst/")
    assert details["company"] == "Patrianna"
    assert details["salary"] == "EUR 41,300 - 52,250 / year"
    assert "Strong SQL" in details["description"]
    assert "expired" not in details


def test_extract_job_details_salary_text_fallback_ignores_perks_and_funding():
    html = """
    <html><body>
      <div class="job_listing-description">
        We raised a $250M Series C. You get £1,000 learning budget each year.
        Salary range: €65,000 - €85,000 per year.
      </div>
    </body></html>
    """
    scraper = EURemoteJobsScraper()
    scraper.client = SimpleNamespace(
        get=lambda url: SimpleNamespace(
            status_code=200,
            text=html,
            url="https://euremotejobs.com/job/data-analyst/",
        )
    )
    details = scraper.extract_job_details("https://euremotejobs.com/job/data-analyst/")
    assert details["salary"] == "€65,000 - 85,000 / year"
