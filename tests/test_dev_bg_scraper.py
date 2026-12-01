import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.scrapers.dev_bg import DevBgScraper, _matches_devbg_keyword


SEARCH_HTML = """
<html><body>
  <div class="job-list-item">
    <a class="overlay-link" href="https://dev.bg/company/jobads/bulwork-plc-automation-engineer/"></a>
    <h6 class="job-title">PLC AUTOMATION ENGINEER</h6>
    <span class="company-name">Bulwork</span>
  </div>
  <div class="job-list-item">
    <a class="overlay-link" href="https://dev.bg/company/jobads/gamito-jira-atlassian-automation/"></a>
    <h6 class="job-title">JIRA / Atlassian Automation Engineer</h6>
    <span class="company-name">Gamito</span>
  </div>
  <div class="job-list-item">
    <a class="overlay-link" href="https://dev.bg/event/building-ai-automation-with-net-and-n8n/"></a>
    <h6 class="job-title">Building AI Automation Event</h6>
  </div>
  <div class="job-list-item">
    <a class="overlay-link" href="https://dev.bg/company/jobads/first-ai-automation-engineer/"></a>
    <h6 class="job-title">AI Automation Engineer</h6>
    <span class="company-name">FIRST</span>
  </div>
</body></html>
"""

DETAIL_HTML = """
<html><body>
  <div class="container-single-job">
    <div class="box">
      <span>Публикувана преди 15 часа</span>
      <span>Запази</span>
      <span>Съобщи проблем</span>
      <form><select><option>—Please choose an option—</option></select></form>
    </div>
    <div class="tags-wrap">
      <span class="badge blue">2 500 - 2 800 €</span>
    </div>
    <div class="job_description">
      <p>We are building next-generation AI agents with Python and FastAPI.</p>
      <p>Requirements: 3+ years experience.</p>
    </div>
  </div>
</body></html>
"""


def test_devbg_keyword_relevance_filters_generic_false_positives():
    assert _matches_devbg_keyword("AI Automation", "AI Automation Engineer")
    assert _matches_devbg_keyword("AI Automation", "Business Automation & AI Developer")
    assert not _matches_devbg_keyword("AI Automation", "PLC AUTOMATION ENGINEER")
    assert not _matches_devbg_keyword("AI Automation", "JIRA / Atlassian Automation Engineer")
    assert not _matches_devbg_keyword("Agentic AI Engineer", "SecOps Engineer")
    assert not _matches_devbg_keyword("Agentic AI Engineer", "Application Operations Engineer")
    assert _matches_devbg_keyword("Agentic AI Engineer", "Senior AI Engineer – Agentic Systems")
    assert _matches_devbg_keyword("Data Analyst", "Senior Data Analyst")
    assert not _matches_devbg_keyword("Data Analyst", "QA Analyst")


def test_devbg_search_skips_non_jobads_and_irrelevant_cards():
    scraper = DevBgScraper()
    scraper.dev_bg_categories = []
    scraper.blacklist_titles = []
    scraper.blacklist_companies = []
    scraper.client = SimpleNamespace(
        get=lambda url: SimpleNamespace(status_code=200, text=SEARCH_HTML)
    )
    jobs = scraper.search(["AI Automation"], max_jobs=10)
    assert len(jobs) == 1
    assert jobs[0].title == "AI Automation Engineer"
    assert jobs[0].company == "FIRST"


def test_devbg_extract_job_details_reads_job_description_not_header_box():
    scraper = DevBgScraper()
    scraper.client = SimpleNamespace(
        get=lambda url: SimpleNamespace(status_code=200, text=DETAIL_HTML)
    )
    details = scraper.extract_job_details("https://dev.bg/company/jobads/first-ai-automation-engineer/")
    assert "next-generation AI agents" in details["description"]
    assert "Съобщи проблем" not in details["description"]
    assert "Please choose an option" not in details["description"]
    assert details["salary"] == "2 500 - 2 800 €"
