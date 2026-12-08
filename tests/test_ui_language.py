import sys
from pathlib import Path
from unittest.mock import MagicMock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest
from fastapi.testclient import TestClient

from src.api import rate_limit as rl
from src.api.dependencies import get_current_user_required, get_ui_lang
from src.api.main import MAX_REQUEST_BYTES, app
from src.api.routers import search, waitlist
from src.intelligence import keyword_advisor
from src.intelligence.gemini_analyzer import GeminiJobAnalyzer
from src.intelligence.market_insights import MarketInsightsGenerator

EN = "Write all text values in English."
BG = "Пиши всички текстови стойности на български."
TEST_USER = {"id": "00000000-0000-0000-0000-000000000009", "email": "lang@example.com", "access_token": None}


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


@pytest.mark.parametrize("headers,expected", [({}, "Request body is too large."), ({"X-UI-Language": "bg"}, "Заявката е твърде голяма.")])
def test_body_size_limit_413_language(headers, expected):
    client = TestClient(app)
    res = client.post(
        "/api/settings",
        content=b"x" * (MAX_REQUEST_BYTES + 1),
        headers={"content-type": "application/json", **headers},
    )
    assert res.status_code == 413
    assert res.json()["detail"] == expected


def test_rate_limit_429_language(monkeypatch):
    monkeypatch.setattr(waitlist, "get_service_role_client", lambda: None)
    monkeypatch.setattr(waitlist, "get_supabase_client", lambda: None)
    client = TestClient(app)
    rl._HITS.clear()
    try:
        for _ in range(10):
            client.get("/api/waitlist/check/lang@example.com")
        res_en = client.get("/api/waitlist/check/lang@example.com")
        assert res_en.status_code == 429
        assert res_en.json()["detail"] == "Too many requests. Please try again later."

        res_bg = client.get("/api/waitlist/check/lang@example.com", headers={"X-UI-Language": "bg"})
        assert res_bg.status_code == 429
        assert res_bg.json()["detail"] == "Твърде много заявки. Опитайте отново по-късно."
    finally:
        rl._HITS.clear()


@pytest.mark.parametrize("headers,expected", [({}, "temporarily unavailable"), ({"X-UI-Language": "bg"}, "временно недостъпна")])
def test_waitlist_check_language(monkeypatch, headers, expected):
    monkeypatch.setattr(waitlist, "get_service_role_client", lambda: None)
    monkeypatch.setattr(waitlist, "get_supabase_client", lambda: None)
    rl._HITS.clear()
    try:
        res = TestClient(app).get("/api/waitlist/check/a@example.com", headers=headers)
        assert res.status_code == 200
        assert expected in res.json()["message"]
    finally:
        rl._HITS.clear()


@pytest.mark.parametrize(
    "lang,expected_log,expected_err",
    [
        ("en", "Starting background search task", "Add at least one keyword"),
        ("bg", "Стартиране на фоновата задача", "Добави поне една ключова дума"),
    ],
)
def test_search_task_logs_and_errors_language(monkeypatch, lang, expected_log, expected_err):
    monkeypatch.setattr(search, "_load_user_settings", lambda *a: {"sources": ["jobs_bg"]})
    monkeypatch.setattr(search, "get_repository", lambda **kw: object())
    updates = []
    monkeypatch.setattr(search, "_update_task", lambda task_id, **kw: updates.append(kw))
    search.execute_search_job("t-lang", search.SearchRequest(), TEST_USER["id"], None, language=lang)
    logs = [u["log_msg"] for u in updates if u.get("log_msg")]
    errors = [u["error"] for u in updates if u.get("error")]
    assert any(expected_log in line for line in logs)
    assert any(expected_err in err for err in errors)


def test_search_start_409_and_init_log_language(monkeypatch):
    app.dependency_overrides[get_current_user_required] = lambda: TEST_USER
    search.TASK_REGISTRY.clear()
    monkeypatch.setattr(search, "execute_search_job", lambda **kwargs: None)
    try:
        client = TestClient(app)
        res_en = client.post("/api/search/start", json={})
        assert res_en.status_code == 200
        assert any("Initialized task" in line for line in res_en.json()["logs"])

        conflict_en = client.post("/api/search/start", json={})
        assert conflict_en.status_code == 409
        assert "already active" in conflict_en.json()["detail"]

        conflict_bg = client.post("/api/search/start", json={}, headers={"X-UI-Language": "bg"})
        assert conflict_bg.status_code == 409
        assert "активно търсене" in conflict_bg.json()["detail"]
    finally:
        app.dependency_overrides.clear()
        search.TASK_REGISTRY.clear()


@pytest.mark.parametrize(
    "lang,empty_sub,heuristic_sub",
    [
        ("en", "Not enough jobs", "Agentic AI Market Analysis"),
        ("bg", "Няма достатъчно обяви", "Анализ на пазара за Agentic AI роли"),
    ],
)
def test_market_insights_empty_and_heuristic_language(tmp_path, lang, empty_sub, heuristic_sub):
    fake_analyzer = MagicMock()
    fake_analyzer.is_configured.return_value = False

    empty_repo = MagicMock()
    empty_repo.get_all_descriptions_for_market_analysis.return_value = []
    empty_repo.get_stats.return_value = {"total_jobs": 0}
    gen = MarketInsightsGenerator(empty_repo, fake_analyzer)
    gen.reports_dir = tmp_path
    assert empty_sub in gen.generate_report(language=lang)

    repo = MagicMock()
    repo.get_all_descriptions_for_market_analysis.return_value = [
        {"title": "AI Engineer", "company": "Acme", "location": "Sofia", "description": "Python FastAPI RAG"}
    ]
    repo.get_stats.return_value = {"total_jobs": 1}
    gen2 = MarketInsightsGenerator(repo, fake_analyzer)
    gen2.reports_dir = tmp_path
    report = gen2.generate_report(language=lang)
    assert heuristic_sub in report
    assert ("in 1 jobs" if lang == "en" else "в 1 обяви") in report
