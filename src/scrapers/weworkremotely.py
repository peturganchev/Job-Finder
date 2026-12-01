import re
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from typing import List, Optional

import httpx
from bs4 import BeautifulSoup

from src.database.models import ApplicationStatus, Job, JobSource
from src.scrapers.base_scraper import BaseScraper, extract_salary_from_text
from src.scrapers.dev_bg import safe_job_url

FEEDS = [
    "https://weworkremotely.com/categories/remote-programming-jobs.rss",
    "https://weworkremotely.com/categories/remote-devops-sysadmin-jobs.rss",
    "https://weworkremotely.com/categories/remote-product-jobs.rss",
]
USER_AGENT = "Job-Finder/2.0 (+https://job-finder.archevyn.dev)"
_REGION_OK = re.compile(r"worldwide|anywhere|europe|emea|bulgaria|\beu\b", re.I)


def _region_allowed(region: str) -> bool:
    return not region or bool(_REGION_OK.search(region))


def _kw_match(kw: str, text: str) -> bool:
    kw = kw.strip().lower()
    if not kw:
        return False
    if len(kw) <= 3:
        return re.search(rf"(?<!\w){re.escape(kw)}(?!\w)", text) is not None
    return kw in text


class WeWorkRemotelyScraper(BaseScraper):
    def __init__(self, page=None):
        super().__init__(page, name="weworkremotely")
        self.client = httpx.Client(
            timeout=15.0, follow_redirects=True, headers={"User-Agent": USER_AGENT}
        )
        self._items: Optional[List[dict]] = None

    def _load_items(self) -> List[dict]:
        if self._items is not None:
            return self._items
        items: List[dict] = []
        for feed in FEEDS:
            try:
                resp = self.client.get(feed)
                if resp.status_code != 200:
                    print(f"⚠️ [WeWorkRemotely] {feed}: HTTP {resp.status_code}")
                    continue
                root = ET.fromstring(resp.content)
            except Exception as e:
                print(f"⚠️ [WeWorkRemotely] {feed}: {e}")
                continue
            for it in root.iter("item"):
                def txt(tag):
                    return (it.findtext(tag) or "").strip()
                raw_title = txt("title")
                if ": " in raw_title:
                    company, title = raw_title.split(": ", 1)
                else:
                    company, title = "We Work Remotely", raw_title
                desc = BeautifulSoup(txt("description"), "html.parser").get_text(
                    separator="\n", strip=True
                )
                items.append({
                    "company": company.strip(),
                    "title": title.strip(),
                    "region": txt("region"),
                    "category": txt("category"),
                    "description": desc[:20000],
                    "pub": txt("pubDate"),
                    "link": txt("link") or txt("guid"),
                })
        self._items = items
        return items

    def search(self, keywords: List[str], max_jobs: int = 25) -> List[Job]:
        found: List[Job] = []
        seen = set()
        items = self._load_items()
        for kw in keywords:
            if len(found) >= max_jobs:
                break
            self.set_search_context([kw])
            for it in items:
                if len(found) >= max_jobs:
                    break
                if not _region_allowed(it["region"]):
                    continue
                hay = f"{it['title']}\n{it['category']}".lower()  # description matches are mostly noise
                if not _kw_match(kw, hay):
                    continue
                url = safe_job_url(it["link"], "https://weworkremotely.com/", "weworkremotely.com")
                if not url or url in seen:
                    continue
                if self.is_blacklisted(it["title"], it["company"]):
                    continue
                seen.add(url)
                posted = None
                try:
                    posted = parsedate_to_datetime(it["pub"]).date().isoformat()
                except Exception:
                    pass
                found.append(Job(
                    job_id=url.rstrip("/").split("/")[-1],
                    title=it["title"],
                    company=it["company"],
                    location="Remote · " + (it["region"] or "Worldwide"),
                    url=url,
                    description=it["description"],
                    salary=extract_salary_from_text(it["description"]),
                    posted_date=posted,
                    source=JobSource.WEWORKREMOTELY,
                    status=ApplicationStatus.NEW,
                    search_keyword=kw,
                ))
        return found

    def extract_job_details(self, job_url: str) -> dict:
        return {}
