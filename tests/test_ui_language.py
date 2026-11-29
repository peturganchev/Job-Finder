from unittest.mock import MagicMock

import pytest

from src.api.dependencies import get_ui_lang
from src.intelligence import keyword_advisor
from src.intelligence.gemini_analyzer import GeminiJobAnalyzer

EN = "Write all text values in English."
BG = "Пиши всички текстови стойности на български."


@pytest.mark.parametrize("value,expected", [(None, "en"), ("en", "en"), ("bg", "bg"), ("de", "en"), ("BG", "bg"), ("", "en")])
def test_get_ui_lang(value, expected):
    assert get_ui_lang(value) == expected


@pytest.mark.parametrize("lang,present,absent", [("en", EN, BG), ("bg", BG, EN)])
def test_keyword_prompt_language(lang, present, absent):
    prompt = keyword_advisor._build_prompt({"goal": "x"}, None, lang)
    assert present in prompt and absent not in prompt


@pytest.mark.parametrize("lang", ["en", "bg"])
def test_cover_letter_follows_the_job_ad_language(lang):
    analyzer = GeminiJobAnalyzer.__new__(GeminiJobAnalyzer)
    analyzer.api_key = "k"
    analyzer.model_name = "gemini-2.5-flash"
    analyzer.profile = {"name": "A"}
    analyzer.client = MagicMock()
    analyzer.client.models.generate_content.return_value = MagicMock(text="letter")
    analyzer.is_configured = lambda: True
    analyzer.is_agent_model = lambda *a: False
    assert analyzer.generate_full_cover_letter("Dev", "Acme", "desc", language=lang) == "letter"
    prompt = analyzer.client.models.generate_content.call_args.kwargs["contents"]
    # The letter goes to the employer, so it follows the ad, not the UI language.
    assert "езика на обявата" in prompt and EN not in prompt and BG not in prompt
