"""
Base Scraper Class.
Defines the standard interface and common filtering logic across all job boards.
"""
from abc import ABC, abstractmethod
import re
from typing import Any, List, Optional
import yaml
from pathlib import Path
from playwright.sync_api import Page
from src.database.models import Job

_UNIT_LABELS = {
    "YEAR": "year",
    "ANNUAL": "year",
    "ANNUALLY": "year",
    "YR": "year",
    "MONTH": "month",
    "MONTHLY": "month",
    "MO": "month",
    "DAY": "day",
    "DAILY": "day",
    "HOUR": "hour",
    "HOURLY": "hour",
    "HR": "hour",
}

_CURRENCY_PREFIX = r"(?:€|\$|£|EUR|USD|GBP|BGN)"
_NUM = r"\d{1,3}(?:[,\s]\d{3})+|\d+(?:\.\d{1,2})?[kK]?"
_UNIT_RE = r"(?:/|\s+per\s+|\s+a\s+|\s+)(year|yr|annually|annual|month|mo|monthly|hour|hr|hourly|day|daily)\b"
_SALARY_RANGE_RE = re.compile(
    rf"(?P<cur>{_CURRENCY_PREFIX})\s?(?P<lo>{_NUM})(?!\s*(?:[mMbB]\b|million|billion))"
    rf"\s*(?:-|–|—|\bto\b)\s*"
    rf"(?:{_CURRENCY_PREFIX}\s?)?(?P<hi>{_NUM})(?!\s*(?:[mMbB]\b|million|billion))"
    rf"(?:\s*{_UNIT_RE})?",
    re.I,
)
_SALARY_SINGLE_RE = re.compile(
    rf"(?P<cur>{_CURRENCY_PREFIX})\s?(?P<val>{_NUM})(?!\s*(?:[mMbB]\b|million|billion))"
    rf"\s*{_UNIT_RE}",
    re.I,
)
_NOISE_CTX_RE = re.compile(
    r"\b(?:raised|series\s+[a-z]|funding|valuation|revenue|arr|earned|stipend|learning\s+budget|budget\s+for|allowance|relocation|sign[- ]?on)\b",
    re.I,
)


def _parse_amount(raw: str) -> Optional[float]:
    s = (raw or "").strip().replace(",", "").replace(" ", "")
    mult = 1.0
    if s.lower().endswith("k"):
        mult = 1000.0
        s = s[:-1]
    try:
        val = float(s) * mult
        return val if val > 0 else None
    except ValueError:
        return None


def _valid_salary_amount(val: float, unit: Optional[str]) -> bool:
    if unit == "hour":
        return 15 <= val <= 500
    if unit == "day":
        return 100 <= val <= 3_000
    if unit == "month":
        return 800 <= val <= 40_000
    # Annual or unspecified range
    return 12_000 <= val <= 600_000


def format_jsonld_salary(base_salary: Any) -> Optional[str]:
    """Formats schema.org JobPosting.baseSalary into a clean display string."""
    if isinstance(base_salary, list):
        for entry in base_salary:
            formatted = format_jsonld_salary(entry)
            if formatted:
                return formatted
        return None
    if not isinstance(base_salary, dict):
        return None

    currency = str(base_salary.get("currency") or "").strip().upper()
    val = base_salary.get("value")
    lo = hi = None
    unit_raw = base_salary.get("unitText")

    if isinstance(val, dict):
        lo = _parse_amount(str(val.get("minValue"))) if val.get("minValue") is not None else None
        hi = _parse_amount(str(val.get("maxValue"))) if val.get("maxValue") is not None else None
        if lo is None and hi is None and val.get("value") is not None:
            lo = _parse_amount(str(val.get("value")))
        unit_raw = val.get("unitText") or unit_raw
    elif val is not None:
        lo = _parse_amount(str(val))

    unit = _UNIT_LABELS.get(str(unit_raw or "").strip().upper())
    check_val = hi or lo
    if check_val is None or not _valid_salary_amount(check_val, unit):
        return None

    def _fmt(n: float) -> str:
        return f"{int(round(n)):,}"

    prefix = f"{currency} " if currency else ""
    suffix = f" / {unit}" if unit else ""
    if lo and hi and hi > lo:
        return f"{prefix}{_fmt(lo)} - {_fmt(hi)}{suffix}".strip()
    return f"{prefix}{_fmt(lo or hi)}{suffix}".strip()


def _same_sentence_context(text: str, start: int, end: int, radius: int = 50) -> str:
    left = text[max(0, start - radius):start]
    right = text[end:min(len(text), end + radius)]
    # Stop at sentence/line boundaries so perks in an adjacent sentence don't hide a real salary
    left = re.split(r"(?:\.\s|\n|;)", left)[-1]
    right = re.split(r"(?:\.\s|\n|;)", right)[0]
    return left + text[start:end] + right


def extract_salary_from_text(text: str) -> Optional[str]:
    """Conservatively extracts an explicit salary range or rate from job text, skipping funding/perks."""
    if not text:
        return None
    for rx, is_range in ((_SALARY_RANGE_RE, True), (_SALARY_SINGLE_RE, False)):
        for m in rx.finditer(text):
            ctx = _same_sentence_context(text, m.start(), m.end())
            if _NOISE_CTX_RE.search(ctx):
                continue
            unit_raw = m.group(m.lastindex) if m.lastindex and m.group(m.lastindex) else None
            unit = _UNIT_LABELS.get(unit_raw.upper()) if unit_raw else None
            cur = m.group("cur").upper() if len(m.group("cur")) > 1 else m.group("cur")
            sep = " " if len(cur) > 1 else ""
            if is_range:
                lo = _parse_amount(m.group("lo"))
                hi = _parse_amount(m.group("hi"))
                if not lo or not hi or hi < lo:
                    continue
                if not (_valid_salary_amount(lo, unit) and _valid_salary_amount(hi, unit)):
                    continue
                suffix = f" / {unit}" if unit else ""
                return f"{cur}{sep}{int(round(lo)):,} - {int(round(hi)):,}{suffix}"
            else:
                val = _parse_amount(m.group("val"))
                if not val or not unit or not _valid_salary_amount(val, unit):
                    continue
                return f"{cur}{sep}{int(round(val)):,} / {unit}"
    return None


def load_filters() -> dict:
    fpath = Path("config/filters.yaml")
    if fpath.exists():
        with open(fpath, "r", encoding="utf-8") as f:
            return yaml.safe_load(f)
    return {}


class BaseScraper(ABC):
    def __init__(self, page: Page, name: str = "base"):
        from src.settings_manager import SettingsManager
        self.page = page
        self.name = name
        self.filters = load_filters()
        settings = SettingsManager().load()
        self.location = settings.search.location or "Bulgaria"
        self.remote_location = getattr(settings.search, "remote_location", "Worldwide")
        self.dev_bg_categories = list(settings.sources.dev_bg_categories)
        self._base_blacklist_titles = list(settings.blacklist_title)
        self.blacklist_titles = [w.lower() for w in self._base_blacklist_titles]
        self.blacklist_companies = [c.lower() for c in settings.blacklist_companies]

    def set_search_context(self, keywords: List[str], location: Optional[str] = None):
        """Задава локация и премахва думи от черния списък, които съвпадат с текущото търсене."""
        from src.settings_manager import SettingsManager
        if location:
            self.location = location
        effective = SettingsManager.effective_blacklist(self._base_blacklist_titles, keywords)
        removed = set(self._base_blacklist_titles) - set(effective)
        if removed:
            print(f"ℹ️ [{self.name}] Изключени от черния списък за това търсене: {', '.join(sorted(removed))}")
        self.blacklist_titles = [w.lower() for w in effective]

    def is_blacklisted(self, title: str, company: str = "") -> bool:
        """Проверява дали заглавието или компанията съдържат думи от черния списък."""
        t_lower = title.lower()
        c_lower = company.lower()

        for bad_title in self.blacklist_titles:
            if bad_title in t_lower:
                return True

        for bad_company in self.blacklist_companies:
            if bad_company in c_lower:
                return True

        return False

    @abstractmethod
    def search(self, keywords: List[str], max_jobs: int = 25) -> List[Job]:
        """Извлича списък с обяви по зададените ключови думи."""
        pass

    @abstractmethod
    def extract_job_details(self, job_url: str) -> dict:
        """Посещава страницата на обявата и извлича пълното описание, заплата, изисквания."""
        pass
