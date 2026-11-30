import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest
from fastapi.testclient import TestClient

from src.api import dependencies
from src.api.dependencies import get_current_user_required, get_repo
from src.api.main import app
from src.database.models import Job
from src.intelligence.gemini_analyzer import GeminiJobAnalyzer
from src.intelligence.skills import canonical_skills, reconcile, skill_matches


def test_matching():
    assert skill_matches("RAG", ["Advanced RAG"])
    assert skill_matches("Advanced RAG", ["RAG"])
    assert skill_matches("Python scripting", ["Python"])
    assert skill_matches("K8s", ["Kubernetes"])
    assert skill_matches("Retrieval Augmented Generation", ["RAG"])
    assert skill_matches("Postgres", ["PostgreSQL"])
    assert skill_matches("Experience with Python", ["Python"])
    assert not skill_matches("Java", ["JavaScript"])
    assert not skill_matches("Go", ["Django"])
    assert not skill_matches("", ["Python"])


def test_reconcile_rules():
    canon = ["Python", "RAG"]
    assert reconcile(["x"], ["y"], []) == (["x"], ["y"])
    m, x = reconcile(["Python", "Java"], ["Advanced RAG", "Docker", "python"], canon)
    assert m == ["Python", "Advanced RAG"]
    assert x == ["Docker"]


def test_canonical_flat_nested_and_roadmap():
    flat = {"name": "A", "current_skills": ["Docker", "docker", "SQL"]}
    nested = {"candidate": {"current_skills": ["Docker"]}}
    assert canonical_skills(flat, {}) == ["Docker", "SQL"]
    assert canonical_skills(nested, {}) == ["Docker"]
    c = canonical_skills(nested, {"sk_p12": True, "sk_p4": False, "_ui_preferences": {}})
    assert "RAG" in c and "LangChain" not in c


def test_learned_skills_uses_passed_dict():
    a = GeminiJobAnalyzer(use_local_fallback=False, roadmap_progress={"sk_p4": True})
    assert "LangChain" in a._get_learned_skills()
    b = GeminiJobAnalyzer(use_local_fallback=False)
    assert "нито един" in b._get_learned_skills()


def test_analyzer_heuristic_is_profile_driven():
    a = GeminiJobAnalyzer(
        profile_data={
            "current_skills": ["SQL", "Excel", "Python"],
            "target_roles": ["Data Analyst"],
        },
        use_local_fallback=False,
        roadmap_progress={},
    )
    r = a._heuristic_fallback(
        "Data Analyst, Investment Risk & Performance",
        "Strong SQL and Excel skills required; PowerBI is a plus.",
        language="en",
        reason="no_key",
    )
    assert r["matched_skills"] == ["SQL", "Excel"]
    assert r["missing_skills"] == []
    assert "LANGCHAIN" not in r["missing_skills"]
    assert "LLAMAINDEX" not in r["missing_skills"]
    assert "CREWAI" not in r["missing_skills"]
    assert r["match_score"] >= 70
    assert "without a Gemini API key" in r["ai_summary"]

    r_err_bg = a._heuristic_fallback(
        "Data Analyst",
        "SQL",
        language="bg",
        reason="api_error",
    )
    assert "Временна грешка при Gemini анализа" in r_err_bg["ai_summary"]


def test_agent_model_falls_back_to_standard_gemini_on_error():
    import json
    from types import SimpleNamespace

    a = GeminiJobAnalyzer(
        api_key="test-key",
        model_name="antigravity",
        profile_data={
            "name": "Elena",
            "current_skills": ["SQL", "Excel"],
            "target_roles": ["Data Analyst"],
        },
        use_local_fallback=False,
        roadmap_progress={},
    )
    assert a.model_name == "antigravity-preview-latest"
    assert a.is_agent_model()

    calls = []

    class FakeInteractions:
        def create(self, **kwargs):
            assert kwargs.get("environment") == "remote"
            assert "generation_config" not in kwargs
            calls.append(("interactions", kwargs.get("agent")))
            raise RuntimeError("interactions endpoint unavailable")

    class FakeModels:
        def generate_content(self, model, contents, config=None):
            calls.append(("generate_content", model))
            assert "Agentic AI" not in contents
            assert "LangChain" not in contents
            payload = [
                {
                    "job_id": "j1",
                    "match_score": 88,
                    "ai_summary": "Strong data analyst match.",
                    "matched_skills": ["SQL"],
                    "missing_skills": ["PowerBI"],
                    "recommendation": "apply",
                    "cover_letter_intro": "Excited to apply.",
                }
            ]
            return SimpleNamespace(text=json.dumps(payload))

    a.client = SimpleNamespace(interactions=FakeInteractions(), models=FakeModels())

    out = a.analyze_jobs_batch(
        [
            {
                "job_id": "j1",
                "title": "Data Analyst, Investment Risk & Performance",
                "company": "Acme Capital",
                "location": "Sofia",
                "description": "SQL, Excel, PowerBI",
            }
        ],
        language="en",
    )
    assert calls == [
        ("interactions", "antigravity-preview-latest"),
        ("generate_content", "gemini-3.5-flash-lite"),
    ]
    assert out["j1"]["match_score"] == 88
    assert out["j1"]["matched_skills"] == ["SQL"]
    assert out["j1"]["missing_skills"] == ["PowerBI"]
    assert out["j1"]["ai_summary"] == "Strong data analyst match."


def test_cover_letter_prompt_has_no_hardcoded_ai_stack_for_non_ai_profile():
    from types import SimpleNamespace
    from src.intelligence.gemini_analyzer import PREFERRED_GEMINI_MODELS, STANDARD_FALLBACK_MODELS

    assert PREFERRED_GEMINI_MODELS[0] == "antigravity-preview-latest"
    assert not any("2.5" in m for m in PREFERRED_GEMINI_MODELS + STANDARD_FALLBACK_MODELS)

    a = GeminiJobAnalyzer(
        api_key="test-key",
        model_name="gemini-3.8-flash",
        profile_data={
            "name": "Elena",
            "current_title": "Financial Data Analyst",
            "current_skills": ["SQL", "Excel", "Bloomberg"],
            "target_roles": ["Data Analyst"],
        },
        use_local_fallback=False,
        roadmap_progress={},
    )
    captured = {}

    class FakeModels:
        def generate_content(self, model, contents, config=None):
            captured["model"] = model
            captured["contents"] = contents
            return SimpleNamespace(text="Dear Hiring Manager, ...")

    a.client = SimpleNamespace(models=FakeModels())
    letter = a.generate_full_cover_letter(
        "Data Analyst, Investment Risk & Performance",
        "Acme Capital",
        "Looking for SQL & investment risk reporting.",
        language="en",
    )
    assert letter == "Dear Hiring Manager, ..."
    assert captured["model"] == "gemini-3.8-flash"
    assert "LangChain" not in captured["contents"]
    assert "CrewAI" not in captured["contents"]
    assert "Agentic AI" not in captured["contents"]


class FakeRepo:
    def __init__(self, jobs):
        self.jobs = jobs
        self.writes = []

    def get_all_jobs(self, **kw):
        return self.jobs

    def update_skill_coverage(self, job_id, m, x):
        self.writes.append((job_id, m, x))
        return True


class FakeClient:
    def __init__(self, row):
        self.row = row

    def table(self, _):
        return self

    def __getattr__(self, n):
        return lambda *a, **k: self

    def execute(self):
        class R:
            pass
        r = R()
        r.data = [self.row] if self.row else []
        return r


def _job(i, m, x):
    return Job(id=i, source="s", job_id=str(i), title="t", company="c", location="l", url="u", matched_skills=m, missing_skills=x)


@pytest.fixture
def api(monkeypatch):
    app.dependency_overrides[get_current_user_required] = lambda: {"id": "u1", "access_token": None}
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_recompute_endpoint_writes_only_changed(api, monkeypatch):
    import src.api.routers.jobs as jobs_router
    row = {"profile_data": {"current_skills": ["Python"]}, "roadmap_progress": {"sk_p12": True}}
    monkeypatch.setattr(jobs_router, "get_user_settings_client", lambda token: FakeClient(row))
    repo = FakeRepo([
        _job(1, ["Python"], ["RAG"]),
        _job(2, ["Python"], ["Docker"]),
        _job(3, [], []),
    ])
    app.dependency_overrides[get_repo] = lambda: repo
    res = api.post("/api/jobs/recompute-skills")
    assert res.status_code == 200, res.text
    assert res.json() == {"updated": 1, "total": 2}
    assert repo.writes == [(1, ["Python", "RAG"], [])]


def test_recompute_endpoint_empty_canonical_400(api, monkeypatch):
    import src.api.routers.jobs as jobs_router
    monkeypatch.setattr(jobs_router, "get_user_settings_client", lambda token: FakeClient(None))
    app.dependency_overrides[get_repo] = lambda: FakeRepo([])
    res = api.post("/api/jobs/recompute-skills")
    assert res.status_code == 400
