import os
from datetime import datetime, timezone
from typing import List, Optional

import httpx
from bs4 import BeautifulSoup

from src.database.models import ApplicationStatus, Job, JobSource
from src.scrapers.base_scraper import BaseScraper
from src.scrapers.dev_bg import safe_job_url

API_URL = "https://himalayas.app/jobs/api/search"
MAX_PAGES = 3


def _num(n) -> str:
    return f"{int(n):,}".replace(",", " ")


def _fmt_salary(job: dict) -> Optional[str]:
    lo, hi = job.get("minSalary"), job.get("maxSalary")
    if not lo and not hi:
        return None
    amount = f"{_num(lo)}–{_num(hi)}" if lo and hi else _num(lo or hi)
    cur = job.get("currency") or ""
    period = job.get("salaryPeriod") or ""
    return " ".join(p for p in (amount, cur) if p) + (f" / {period}" if period else "")


def _fmt_date(value) -> Optional[str]:
    try:
        return datetime.fromtimestamp(int(value), tz=timezone.utc).date().isoformat()
    except (TypeError, ValueError, OverflowError, OSError):
        return None


class HimalayasScraper(BaseScraper):
    def __init__(self, page=None):
        super().__init__(page, name="himalayas")
        headers = {"User-Agent": "Job-Finder/2.0 (+https://job-finder.archevyn.dev)"}
        key = os.getenv("HIMALAYAS_API_KEY")
        if key:
            headers["Authorization"] = f"Bearer {key}"
        self.client = httpx.Client(timeout=15.0, headers=headers)

    def _to_job(self, item: dict, kw: str) -> Optional[Job]:
        app_link = (item.get("applicationLink") or "").strip()
        guid = (item.get("guid") or "").strip()
        url = (
            (safe_job_url(app_link, "https://himalayas.app/", "himalayas.app") if app_link else None)
            or (safe_job_url(guid, "https://himalayas.app/", "himalayas.app") if guid else None)
        )
        title = (item.get("title") or "").strip()
        if not url or not title:
            return None
        company = (item.get("companyName") or "").strip() or "Неизвестна"
        restrictions = [str(r) for r in (item.get("locationRestrictions") or [])]
        if not restrictions:
            location = "Remote · Worldwide"
        elif len(restrictions) <= 3:
            location = "Remote · " + ", ".join(restrictions)
        else:  # results are already filtered to jobs open to Bulgaria
            location = f"Remote · Bulgaria + още {len(restrictions) - 1} държави"
        description = BeautifulSoup(item.get("description") or "", "html.parser").get_text("\n", strip=True)[:20000]
        return Job(
            job_id=url.rstrip("/").split("/")[-1],
            title=title,
            company=company,
            location=location,
            url=url,
            salary=_fmt_salary(item),
            posted_date=_fmt_date(item.get("pubDate")),
            description=description,
            source=JobSource.HIMALAYAS,
            status=ApplicationStatus.NEW,
            search_keyword=kw,
        )

    def search(self, keywords: List[str], max_jobs: int = 25) -> List[Job]:
        found_jobs: List[Job] = []
        seen_urls = set()

        for kw in keywords:
            if len(found_jobs) >= max_jobs:
                break
            self.set_search_context([kw])
            print(f"🔍 [Himalayas] Търсене за '{kw}'")
            try:
                for page_no in range(1, MAX_PAGES + 1):
                    if len(found_jobs) >= max_jobs:
                        break
                    resp = self.client.get(API_URL, params={"q": kw, "country": "BG", "page": page_no})
                    resp.raise_for_status()
                    items = resp.json().get("jobs") or []
                    if not items:
                        break
                    for item in items:
                        if len(found_jobs) >= max_jobs:
                            break
                        job = self._to_job(item, kw)
                        if not job or job.url in seen_urls or self.is_blacklisted(job.title, job.company):
                            continue
                        seen_urls.add(job.url)
                        found_jobs.append(job)
            except Exception as e:
                print(f"⚠️ [Himalayas] Грешка за '{kw}': {e}")

        return found_jobs

    def extract_job_details(self, job_url: str) -> dict:
        return {}
