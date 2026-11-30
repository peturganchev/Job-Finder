"""
Email Digest Parser for Jobs.bg notifications.
Parses structured HTML and text digests received via email subscription.
"""
import email as email_lib
from email import policy as email_policy
import re
import os
import json
from typing import List, Dict, Any, Optional
from bs4 import BeautifulSoup
from src.scrapers.dev_bg import safe_job_url


class JobsBgEmailParser:
    """Parses Jobs.bg daily digest email bodies (HTML or Markdown/Plain text)."""

    @staticmethod
    def parse_markdown_or_text(content: str) -> List[Dict[str, Any]]:
        """
        Parses text or markdown digest copied or forwarded from email.
        Matches lines with:
        [Date★ Title](https://www.jobs.bg/job/ID) Location; Remote; Level...
        Skill1; Skill2; Skill3
        [Company](https://www.jobs.bg/company/...)
        """
        jobs = []
        lines = [l.strip() for l in content.splitlines() if l.strip()]
        
        i = 0
        while i < len(lines):
            line = lines[i]
            # Match job title and url: [12.10.26★★★★★ Title](https://www.jobs.bg/job/1234567)
            title_match = re.search(r'\[(?:[\d\.]+[\★,\s\-]*)?(?P<title>[^\]]+)\]\((?P<url>https://www\.jobs\.bg/job/(?P<job_id>\d+))\)\s*(?P<meta>.*)', line)

            if title_match:
                title = title_match.group("title").strip()
                # Clean up any residual stars or date fragments
                title = re.sub(r'^[\★\s,\.\-]+', '', title).strip()
                url = title_match.group("url")
                job_id = title_match.group("job_id")
                meta = title_match.group("meta") or ""
                
                # Check for salary in meta
                salary = None
                salary_m = re.search(r'Заплата\s+([^;]+)', meta)
                if salary_m:
                    salary = salary_m.group(1).strip()
                
                # Location from meta
                location = "София"
                if "София" in meta:
                    location = "София"
                    if "работа от вкъщи" in meta.lower() or "remote" in meta.lower():
                        location += " (Remote / Хибридно)"
                elif meta:
                    loc_part = meta.split(";")[0].strip()
                    if loc_part:
                        location = loc_part

                skills = []
                company = "Работодател от Jobs.bg"
                
                # Look ahead for skills and company
                lookahead_idx = i + 1
                while lookahead_idx < len(lines) and lookahead_idx <= i + 3:
                    cand_line = lines[lookahead_idx]
                    
                    # Next job header? Stop looking ahead
                    if "https://www.jobs.bg/job/" in cand_line:
                        break
                    
                    # Company pattern: [Company Name](https://www.jobs.bg/company/...)
                    comp_match = re.search(r'\[([^\]]+)\]\(https://www\.jobs\.bg/company/[^\)]+\)', cand_line)
                    if comp_match:
                        company = comp_match.group(1).strip()
                        lookahead_idx += 1
                        break
                    elif cand_line.startswith("[") and cand_line.endswith("]"):
                        company = cand_line.strip("[]").strip()
                        lookahead_idx += 1
                        break
                    
                    # Skills line (separated by semicolons, no brackets)
                    if ";" in cand_line and not cand_line.startswith("["):
                        raw_skills = [s.strip() for s in cand_line.split(";") if s.strip()]
                        if len(raw_skills) >= 2 or any(k in cand_line for k in ["Python", "Java", "SQL", "C#", "Linux", "Docker"]):
                            skills = raw_skills
                    
                    lookahead_idx += 1
                
                i = max(i + 1, lookahead_idx)

                jobs.append({
                    "job_id": job_id,
                    "url": url,
                    "title": title,
                    "company": company,
                    "location": location,
                    "salary": salary,
                    "description": f"Мета: {meta}\nУмения: {', '.join(skills)}",
                    "skills": skills,
                    "category": None,
                    "posted_date": title_match.group("raw_date") if "raw_date" in title_match.groupdict() else None,
                    "is_active": True,
                })
            else:
                i += 1

        return jobs

    @staticmethod
    def parse_eml(raw_eml: str) -> List[Dict[str, Any]]:
        """Parses a raw RFC822 .eml message (from Cloudflare Email Worker or Gmail download)."""
        # Use message_from_bytes so UTF-8 8bit MIME parts (e.g. Cyrillic) are decoded cleanly, not escaped.
        msg = email_lib.message_from_bytes(raw_eml.encode("utf-8"), policy=email_policy.default)
        html_part = ""
        text_part = ""
        if msg.is_multipart():
            for part in msg.walk():
                ct = part.get_content_type()
                try:
                    payload = part.get_content()
                except Exception:
                    raw_b = part.get_payload(decode=True)
                    payload = raw_b.decode(part.get_content_charset() or "utf-8", errors="replace") if raw_b else ""
                if not isinstance(payload, str):
                    continue
                if ct == "text/html" and not html_part:
                    html_part = payload
                elif ct == "text/plain" and not text_part:
                    text_part = payload
        else:
            ct = msg.get_content_type()
            try:
                payload = msg.get_content()
            except Exception:
                raw_b = msg.get_payload(decode=True)
                payload = raw_b.decode(msg.get_content_charset() or "utf-8", errors="replace") if raw_b else ""
            if isinstance(payload, str):
                if ct == "text/html":
                    html_part = payload
                else:
                    text_part = payload

        if html_part:
            parsed = JobsBgEmailParser.parse_html(html_part)
            if parsed:
                return parsed
        if text_part:
            return JobsBgEmailParser.parse_markdown_or_text(text_part)
        return []

    @staticmethod
    def parse_html(html_content: str) -> List[Dict[str, Any]]:
        """
        Parses raw HTML email body from Jobs.bg.
        Handles the 2-column <tr> layout (left <td>: date/title/meta/skills, right <td>: company).
        """
        soup = BeautifulSoup(html_content, "html.parser")
        jobs = []

        job_links = soup.select("a[href*='jobs.bg/job/']")
        seen_urls = set()

        for a in job_links:
            raw_href = (a.get("href") or "").strip().split("?")[0]
            url = safe_job_url(raw_href, "https://www.jobs.bg/", "jobs.bg") if raw_href else None
            if not url or url in seen_urls:
                continue

            job_id_m = re.search(r"/job/(\d+)", url)
            if not job_id_m:
                continue
            job_id = job_id_m.group(1)
            seen_urls.add(url)

            # Extract posted_date (DD.MM.YY) & clean title from inside the <a> tag
            posted_date = None
            inner_divs = a.find_all("div", recursive=False)
            if len(inner_divs) >= 2:
                date_txt = inner_divs[0].get_text(" ", strip=True)
                dm = re.match(r"^(\d{2})\.(\d{2})\.(\d{2})$", date_txt)
                if dm:
                    posted_date = f"20{dm.group(3)}-{dm.group(2)}-{dm.group(1)}"
                raw_title = inner_divs[1].get_text(" ", strip=True)
            else:
                raw_title = a.get_text(" ", strip=True)
                dm = re.match(r"^(\d{2})\.(\d{2})\.(\d{2})\b", raw_title)
                if dm:
                    posted_date = f"20{dm.group(3)}-{dm.group(2)}-{dm.group(1)}"
            title = re.sub(r"^\d{2}\.\d{2}\.\d{2}[\s★☆,\xa0]*", "", raw_title)
            title = re.sub(r"^[★☆\s\xa0]+", "", title).strip()

            td = a.find_parent("td") or a.find_parent("div") or a.parent
            tr = a.find_parent("tr")

            # Sibling <div> elements inside left <td>: meta line + optional skills line
            sibling_divs = [d for d in (td.find_all("div", recursive=False) if td else []) if not d.find("a")]
            meta = sibling_divs[0].get_text(" ", strip=True).replace("\xa0", " ").strip() if sibling_divs else ""
            skills_raw = sibling_divs[1].get_text(" ", strip=True).replace("\xa0", " ").strip() if len(sibling_divs) >= 2 else ""
            skills = [s.strip() for s in skills_raw.split(";") if s.strip() and len(s.strip()) <= 50]

            # Location & Remote/Hybrid from meta
            meta_parts = [p.strip() for p in meta.split(";") if p.strip()]
            first_loc = meta_parts[0] if meta_parts else "София"
            is_remote = bool(re.search(r"Дистанционна работа|Fully Remote", meta, re.I))
            is_hybrid = bool(re.search(r"Възможност за работа от вкъщи|Хибридно|Hybrid", meta, re.I))
            if is_remote and "дистанцион" not in first_loc.lower():
                location = f"{first_loc} / Remote"
            elif is_remote:
                location = "Remote"
            elif is_hybrid:
                location = f"{first_loc} / Хибридно"
            else:
                location = first_loc

            # Salary from meta
            salary = None
            sal_m = re.search(r"Заплата\s+([^;]+)", meta)
            if sal_m:
                salary = re.sub(r"\s+", " ", sal_m.group(1)).strip()

            # Company is in the sibling <td> inside the same <tr>
            scope = tr or td
            comp_elem = scope.select_one("a[href*='jobs.bg/company/']") if scope else None
            company = comp_elem.get_text(" ", strip=True) if comp_elem else "Работодател от Jobs.bg"
            company = re.sub(r"\s+", " ", company).strip() or "Работодател от Jobs.bg"

            desc_parts = [p for p in [meta, f"Умения: {', '.join(skills)}" if skills else ""] if p]
            description = "\n".join(desc_parts) if desc_parts else (td.get_text(" ", strip=True) if td else "")

            jobs.append({
                "job_id": job_id,
                "url": url,
                "title": title or raw_title,
                "company": company,
                "location": location,
                "salary": salary,
                "posted_date": posted_date,
                "description": description,
                "skills": skills,
                "category": None,
                "is_active": True,
            })

        return jobs


def batch_categorize_jobs(jobs: List[Dict[str, Any]], gemini_api_key: Optional[str] = None) -> List[Dict[str, Any]]:
    """
    Classifies Jobs.bg positions deterministically (zero tokens, zero latency) using
    classify_job_rule_based; optionally refines via Gemini only if GEMINI_JOBS_BG_API_KEY is set.
    """
    if not jobs:
        return jobs

    for j in jobs:
        if not j.get("category"):
            j["category"] = classify_job_rule_based(
                j.get("title", ""), j.get("description", ""), j.get("skills")
            )

    api_key = gemini_api_key or os.getenv("GEMINI_JOBS_BG_API_KEY")
    if not api_key:
        return jobs

    try:
        from google import genai
        from google.genai import types
        client = genai.Client(api_key=api_key, http_options=types.HttpOptions(timeout=20_000))
        job_items = [
            {"index": idx, "title": j.get("title", ""), "company": j.get("company", ""), "skills": j.get("skills", [])}
            for idx, j in enumerate(jobs)
        ]
        prompt = (
            "Класифицирай следните обяви за работа в Jobs.bg в една от следните точни категории:\n"
            "- IT - Software Development\n"
            "- IT - AI & Machine Learning\n"
            "- IT - DevOps & Cloud\n"
            "- IT - QA & Testing\n"
            "- IT - System Administration & Support\n"
            "- Finance & Accounting\n"
            "- Sales & Marketing\n"
            "- Human Resources & Recruiting\n"
            "- Management & Operations\n"
            "- Logistics & Transport\n"
            "- Engineering & Technical\n"
            "- Customer Service & Hospitality\n"
            "- Other\n\n"
            "Върни САМО валиден JSON масив от обекти с ключове 'index' и 'category'.\n\n"
            f"Обяви:\n{json.dumps(job_items, ensure_ascii=False)}"
        )
        response = client.models.generate_content(model="gemini-3.5-flash-lite", contents=prompt)
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", (response.text or "").strip())
        cat_results = json.loads(text)
        cat_map = {item["index"]: item["category"] for item in cat_results if "index" in item and "category" in item}
        for idx, j in enumerate(jobs):
            if idx in cat_map:
                j["category"] = cat_map[idx]
    except Exception as e:
        print(f"⚠️ Грешка при AI категоризация на Jobs.bg обяви (запазвам rule-based): {e}")

    return jobs


def classify_job_rule_based(title: str, text: str = "", skills: Optional[List[str]] = None) -> str:
    """
    Zero-token deterministic classifier for Jobs.bg positions.
    Accurately categorizes positions across 12 distinct industries based on title and keywords.
    Does not consume any Google AI Studio API quota.
    """
    skills_text = " ".join(skills or [])
    combined = f"{title} {text} {skills_text}".lower()

    # 1. AI & Machine Learning
    if any(k in combined for k in [
        "ai engineer", "machine learning", "deep learning", "llm", "data scientist", 
        "nlp", "computer vision", "generative ai", "prompt engineer", "artificial intelligence",
        "mlops", "pytorch", "tensorflow"
    ]):
        return "IT - AI & Machine Learning"

    # 2. DevOps & Cloud
    if any(k in combined for k in [
        "devops", "cloud engineer", "kubernetes", "docker", "aws", "azure", "gcp", 
        "site reliability", "sre", "terraform", "infrastructure", "ansible", "ci/cd"
    ]):
        return "IT - DevOps & Cloud"

    # 3. QA & Testing
    if any(k in combined for k in [
        "qa", "quality assurance", "test engineer", "automation qa", "selenium", 
        "cypress", "tester", "софтуерен тестер"
    ]):
        return "IT - QA & Testing"

    # 4. Software Development
    if any(k in combined for k in [
        "developer", "software engineer", "frontend", "backend", "fullstack", "full stack", 
        "python", "java", "c#", ".net", "javascript", "typescript", "react", "angular", 
        "vue", "golang", "php", "c++", "ios", "android", "mobile developer", "програмист"
    ]):
        return "IT - Software Development"

    # 5. SysAdmin & Technical Support
    if any(k in combined for k in [
        "helpdesk", "help desk", "system administrator", "системен администратор", 
        "поддръжка", "it support", "network engineer", "технически сътрудник", "service desk"
    ]):
        return "IT - System Administration & Support"

    # 6. Finance & Accounting
    if any(k in combined for k in [
        "счетоводител", "счетоводство", "финанс", "accountant", "payroll", "одитор", 
        "audit", "фактуриране", "банкер", "кредитен", "трз"
    ]):
        return "Finance & Accounting"

    # 7. Sales & Marketing
    if any(k in combined for k in [
        "sales", "marketing", "търговски", "търговец", "продажби", "account manager", 
        "маркетинг", "seo", "social media", "business development", "консултант продажби"
    ]):
        return "Sales & Marketing"

    # 8. Human Resources
    if any(k in combined for k in [
        "hr", "human resources", "recruiter", "подбор", "специалист подбор", "talent acquisition"
    ]):
        return "Human Resources & Recruiting"

    # 9. Management & Operations
    if any(k in combined for k in [
        "project manager", "product manager", "scrum master", "директор", "управител", 
        "оператор въвеждане", "operations", "мениджър", "ръководител", "team lead"
    ]):
        return "Management & Operations"

    # 10. Logistics & Transport
    if any(k in combined for k in [
        "шофьор", "логистика", "склад", "складов", "спедитор", "куриер", "доставчик", "мотокарист"
    ]):
        return "Logistics & Transport"

    # 11. Engineering & Technical
    if any(k in combined for k in [
        "инженер", "електроинженер", "механик", "техник", "cnc", "стругар", 
        "електротехник", "заварчик", "конструктор"
    ]):
        return "Engineering & Technical"

    # 12. Customer Service & Hospitality
    if any(k in combined for k in [
        "хост", "хостеса", "сервитьор", "барман", "клиентско", "call center", 
        "рецепционист", "касиер", "продавач"
    ]):
        return "Customer Service & Hospitality"

    return "Other"

