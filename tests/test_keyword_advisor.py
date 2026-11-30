import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest
from fastapi.testclient import TestClient

from src.api.dependencies import get_analyzer, get_current_user_required
from src.api.main import app
from src.intelligence.keyword_advisor import suggest_keywords

TEST_USER = {"id": "00000000-0000-0000-0000-000000000003", "email": "kw@example.com", "access_token": None}


class FakeClient:
    def __init__(self, text):
        self.text = text
        self.models = self

    def generate_content(self, **kwargs):
        return type("R", (), {"text": self.text})()


class FakeAnalyzer:
    def __init__(self, text="", configured=True, profile=None):
        self.client = FakeClient(text) if configured else None
        self.model_name = "gemini-3.5-flash"
        self.profile = profile or {}
        self._configured = configured

    def is_configured(self):
        return self._configured


GOOD = json.dumps({
    "keywords": [
        {"text": " Python Developer ", "reason": "r" * 300},
        {"text": "python developer", "reason": "dup"},
        {"text": "C++ (Senior);", "reason": "x"},
        {"text": "", "reason": "empty"},
        {"text": "A" * 100, "reason": "long"},
    ] + [{"text": f"kw{i}", "reason": "ok"} for i in range(20)],
    "exclude_titles": [{"text": f"Sales {i}", "reason": "no"} for i in range(9)],
})


@pytest.fixture
def api():
    app.dependency_overrides[get_current_user_required] = lambda: TEST_USER
    yield lambda analyzer: app.dependency_overrides.__setitem__(get_analyzer, lambda: analyzer)
    app.dependency_overrides.clear()


def test_suggest_parses_sanitises_dedupes_caps():
    res = suggest_keywords(FakeAnalyzer(GOOD), {"goal": "x"}, None)
    texts = [k["text"] for k in res["keywords"]]
    assert texts[0] == "Python Developer" and len(res["keywords"][0]["reason"]) == 200
    assert texts[1] == "C++ Senior"
    assert "" not in texts and len(texts) == 10
    assert len({t.lower() for t in texts}) == len(texts)
    assert all(len(t) <= 60 for t in texts)
    assert len(res["exclude_titles"]) == 5


def test_endpoint_ok(api):
    api(FakeAnalyzer(GOOD))
    res = TestClient(app).post("/api/cv/suggest-keywords", json={"goal": "backend"})
    assert res.status_code == 200 and len(res.json()["keywords"]) == 10


def test_endpoint_no_key_400(api):
    api(FakeAnalyzer(configured=False))
    res = TestClient(app).post("/api/cv/suggest-keywords", json={"goal": "x"})
    assert res.status_code == 400 and "Gemini" in res.json()["detail"]


def test_endpoint_empty_input_no_profile_400(api):
    api(FakeAnalyzer(GOOD))
    res = TestClient(app).post("/api/cv/suggest-keywords", json={"city": "София"})
    assert res.status_code == 400 and "Profile" in res.json()["detail"]
    res_bg = TestClient(app).post(
        "/api/cv/suggest-keywords",
        json={"city": "София"},
        headers={"X-UI-Language": "bg"},
    )
    assert res_bg.status_code == 400 and "Профил" in res_bg.json()["detail"]


def test_endpoint_empty_model_output_500(api):
    api(FakeAnalyzer(""))
    res = TestClient(app).post("/api/cv/suggest-keywords", json={"goal": "x"})
    assert res.status_code == 500
