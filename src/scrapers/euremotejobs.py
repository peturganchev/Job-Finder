import json
import httpx
from typing import List
from urllib.parse import quote, urlparse
from bs4 import BeautifulSoup
from src.scrapers.dev_bg import safe_job_url
from src.scrapers.base_scraper import BaseScraper, extract_salary_from_text, format_jsonld_salary
from src.database.models import Job, JobSource, ApplicationStatus


def _is_active_listing_article(item) -> bool:
    """Returns False for expired/draft WordPress job_listing articles."""
    classes = set(item.get("class") or [])
    if "status-expired" in classes or "status-trash" in classes or "status-draft" in classes:
        return False
    status_classes = [c for c in classes if c.startswith("status-")]
    if status_classes and "status-publish" not in status_classes:
        return False
    return True


def _is_valid_job_permalink(url: str) -> bool:
    """Active EU Remote Jobs listings live under /job/<slug>/; expired ones degrade to ?post_type=job_listing&p=..."""
    parsed = urlparse(url)
    path = (parsed.path or "").strip("/")
    parts = [p for p in path.split("/") if p]
    return len(parts) >= 2 and parts[0] == "job"


class EURemoteJobsScraper(BaseScraper):
    def __init__(self, page=None):
        super().__init__(page, name="euremotejobs")
        self.client = httpx.Client(
            timeout=15.0,
            follow_redirects=True,
            headers={"User-Agent": "Mozilla/5.0 (compatible; JobFinder/2.0)"},
        )

    def search(self, keywords: List[str], max_jobs: int = 25) -> List[Job]:
        found_jobs: List[Job] = []
        seen_urls = set()

        for kw in keywords:
            if len(found_jobs) >= max_jobs:
                break
                
            self.set_search_context([kw])
            search_url = f"https://euremotejobs.com/?s={quote(kw)}"
            print(f"🔍 [EU Remote Jobs] Търсене за '{kw}': {search_url}")
            
            try:
                response = self.client.get(search_url)
                if response.status_code != 200:
                    continue
                    
                soup = BeautifulSoup(response.text, "html.parser")
                job_items = soup.find_all("article", class_="job_listing")
                
                for item in job_items:
                    if len(found_jobs) >= max_jobs:
                        break

                    if not _is_active_listing_article(item):
                        continue
                        
                    title_elem = item.find("h2", class_="entry-title")
                    if not title_elem:
                        continue
                    
                    link_elem = title_elem.find("a", href=True)
                    if not link_elem:
                        continue
                        
                    title = title_elem.get_text(strip=True)
                    company = "EU Remote"
                    url = safe_job_url(link_elem["href"], "https://euremotejobs.com/", "euremotejobs.com")
                    
                    if not url or not _is_valid_job_permalink(url) or url in seen_urls:
                        continue
                        
                    if self.is_blacklisted(title, company):
                        continue
                        
                    seen_urls.add(url)
                    
                    location = "EU Remote"
                    
                    job = Job(
                        job_id=url.split("/")[-2] if url.endswith("/") else url.split("/")[-1],
                        title=title,
                        company=company,
                        location=location,
                        url=url,
                        source=JobSource.EUREMOTE,
                        status=ApplicationStatus.NEW,
                        search_keyword=kw
                    )
                    found_jobs.append(job)
                    
            except Exception as e:
                print(f"⚠️ [EU Remote Jobs] Грешка: {e}")

        return found_jobs

    def extract_job_details(self, job_url: str) -> dict:
        try:
            response = self.client.get(job_url)
            if response.status_code != 200:
                return {"expired": response.status_code in (404, 410)}

            final_url = str(response.url)
            if not _is_valid_job_permalink(final_url):
                return {"expired": True}

            soup = BeautifulSoup(response.text, "html.parser")
            desc_elem = soup.select_one(".job_listing-description, .job-description, article")
            description = desc_elem.get_text(separator="\n", strip=True) if desc_elem else ""

            details: dict = {"description": description}

            # Extract authoritative company & salary from JobPosting JSON-LD (avoids sidebar/related job widgets)
            for script in soup.find_all("script", type="application/ld+json"):
                raw = script.string or script.get_text() or ""
                if "JobPosting" not in raw:
                    continue
                try:
                    payload = json.loads(raw)
                except Exception:
                    continue
                items = payload.get("@graph", [payload]) if isinstance(payload, dict) else (payload if isinstance(payload, list) else [])
                for node in items:
                    if isinstance(node, dict) and node.get("@type") == "JobPosting":
                        org = node.get("hiringOrganization")
                        if isinstance(org, dict) and org.get("name"):
                            details["company"] = str(org["name"]).strip()
                        sal = format_jsonld_salary(node.get("baseSalary"))
                        if sal:
                            details["salary"] = sal
                        break
                if "company" in details or "salary" in details:
                    break

            if "salary" not in details:
                sal_text = extract_salary_from_text(description)
                if sal_text:
                    details["salary"] = sal_text

            return details
        except Exception:
            return {}
