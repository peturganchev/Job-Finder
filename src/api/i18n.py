"""Minimal EN/BG localization helpers for API responses and background logs."""
from typing import Optional


def normalize_lang(value: Optional[str]) -> str:
    return "bg" if (value or "").strip().lower() == "bg" else "en"


def msg(lang: str, en: str, bg: str) -> str:
    return bg if lang == "bg" else en


def lang_from_scope(scope: dict) -> str:
    for k, v in scope.get("headers", []):
        if k.lower() == b"x-ui-language":
            return normalize_lang(v.decode("latin-1", errors="ignore"))
    return "en"
