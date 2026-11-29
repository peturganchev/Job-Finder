import re
import httpx
from typing import List, Optional
from bs4 import BeautifulSoup
from src.scrapers.dev_bg import safe_job_url
from src.scrapers.base_scraper import BaseScraper
from src.database.models import Job, JobSource, ApplicationStatus

API_URL = "https://remoteok.com/api"
USER_AGENT = "Job-Finder/2.0 (+https://job-finder.archevyn.dev)"
_GEO_OK = re.compile(r"worldwide|anywhere|global|europe|\beu\b|emea|bulgaria|\bcet\b", re.I)
_HOST = re.compile(r"^(https?://)([^/?#]+)", re.I)


def _geo_ok(location: str) -> bool:
    location = (location or "").strip()
    return not location or bool(_GEO_OK.search(location))


def _kw_in(kw: str, text: str) -> bool:
    kw = kw.strip().lower()
    if not kw:
        return False
    if len(kw) <= 3:
        return re.search(r"(?<!\w)" + re.escape(kw) + r"(?!\w)", text) is not None
    return kw in text


def _salary(lo, hi) -> Optional[str]:
    try:
        lo, hi = int(lo or 0), int(hi or 0)
    except (TypeError, ValueError):
        return None
    if lo > 0 and hi > 0:
        return f"${lo:,}–${hi:,} / год."
    if lo > 0:
        return f"${lo:,}+ / год."
    return None


class RemoteOKScraper(BaseScraper):
    def __init__(self, page=None):
        super().__init__(page, name="remoteok")
        self.client = httpx.Client(timeout=15.0, headers={"User-Agent": USER_AGENT})
        self._items: Optional[list] = None

    def _fetch(self) -> list:
        if self._items is not None:
            return self._items
        items: list = []
        try:
            response = self.client.get(API_URL)
            if response.status_code != 200:
                raise ValueError(f"HTTP {response.status_code}")
            data = response.json()
            items = [d for d in data if isinstance(d, dict) and d.get("id") and d.get("position")]
        except Exception as e:
            print(f"⚠️ [Remote OK] Грешка: {e}")
        self._items = items
        return items

    def search(self, keywords: List[str], max_jobs: int = 25) -> List[Job]:
        found_jobs: List[Job] = []
        seen_urls = set()
        items = self._fetch()

        for kw in keywords:
            if len(found_jobs) >= max_jobs:
                break
            self.set_search_context([kw])
            for item in items:
                if len(found_jobs) >= max_jobs:
                    break
                location = str(item.get("location") or "")
                if not _geo_ok(location):
                    continue
                title = str(item.get("position") or "")
                company = str(item.get("company") or "")
                description = BeautifulSoup(item.get("description") or "", "html.parser").get_text(separator="\n", strip=True)
                tags = " ".join(str(t) for t in (item.get("tags") or []))
                if not _kw_in(kw, f"{title}\n{tags}".lower()):  # description matches are mostly noise
                    continue
                href = str(item.get("url") or "").strip()
                href = _HOST.sub(lambda m: m.group(1) + m.group(2).lower(), href)
                url = safe_job_url(href, "https://remoteok.com/", "remoteok.com")
                if not url or url in seen_urls:
                    continue
                if self.is_blacklisted(title, company):
                    continue
                seen_urls.add(url)
                found_jobs.append(Job(
                    job_id=str(item["id"]),
                    title=title,
                    company=company,
                    location="Remote · " + (location.strip() or "Worldwide"),
                    url=url,
                    salary=_salary(item.get("salary_min"), item.get("salary_max")),
                    posted_date=str(item.get("date") or "")[:10] or None,
                    description=description[:20000],
                    source=JobSource.REMOTEOK,
                    status=ApplicationStatus.NEW,
                    search_keyword=kw,
                ))
        return found_jobs

    def extract_job_details(self, job_url: str) -> dict:
        return {}
