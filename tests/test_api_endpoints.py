import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest
from fastapi.testclient import TestClient

from src.api.dependencies import get_current_user_required
from src.api.main import app
from src.database.models import Job, ApplicationStatus
from src.database.repository import get_repository

client = TestClient(app)
TEST_USER = {
    "id": "00000000-0000-0000-0000-000000000001",
    "email": "test@example.com",
    "access_token": None,
}


@pytest.fixture(autouse=True)
def offline_auth_and_sqlite(monkeypatch, request):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_ANON_KEY", raising=False)
    monkeypatch.delenv("SUPABASE_KEY", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    if request.node.name == "test_unauthorized_access_rejected":
        app.dependency_overrides.clear()
        yield
        app.dependency_overrides.clear()
        return

    app.dependency_overrides[get_current_user_required] = lambda: TEST_USER
    try:
        yield
    finally:
        app.dependency_overrides.clear()


def test_unauthorized_access_rejected():
    """Verify unauthenticated and spoofed X-User-Id requests are rejected with 401."""
    res_no_auth = client.get("/api/jobs")
    assert res_no_auth.status_code == 401

    res_spoofed = client.get(
        "/api/jobs",
        headers={"X-User-Id": "00000000-0000-0000-0000-000000000001"},
    )
    assert res_spoofed.status_code == 401


def test_root():
    """Test root index endpoint."""
    res = client.get("/")
    assert res.status_code == 200, f"Expected 200, got {res.status_code}"
    data = res.json()
    assert data["status"] == "active"
    assert data["version"] == "2.0.0"
    print("✅ GET / passed")


def test_health():
    """Test health check endpoint."""
    res = client.get("/api/health")
    assert res.status_code == 200, f"Expected 200, got {res.status_code}"
    data = res.json()
    assert data["status"] == "healthy"
    assert data["version"] == "2.0.0"
    assert "database" in data
    print(f"✅ GET /api/health passed (DB: {data['database']})")


def test_jobs_list():
    """Test job listing and filtering."""
    res = client.get("/api/jobs")
    assert res.status_code == 200, f"Expected 200, got {res.status_code}"
    data = res.json()
    assert "jobs" in data
    assert "total" in data
    assert isinstance(data["jobs"], list)
    print(f"✅ GET /api/jobs passed (Found {data['total']} positions)")


def test_job_lifecycle():
    """Test creating, fetching, updating status, and deleting a job."""
    repo = get_repository()
    test_job = Job(
        job_id="test_api_99999",
        title="Senior Agentic AI Engineer",
        company="Antigravity Robotics",
        location="Sofia / Remote",
        url="https://antigravity.ai/jobs/test-99999",
        description="Developing autonomous multi-agent pipelines with Python, FastAPI, and LangChain.",
        status=ApplicationStatus.NEW,
    )
    job_id = repo.add_job(test_job)
    assert job_id is not None, "Failed to create test job in repo"
    job_str_id = str(job_id)

    try:
        # 1. Fetch single job
        res_get = client.get(f"/api/jobs/{job_str_id}")
        assert res_get.status_code == 200, f"GET /api/jobs/{job_str_id} failed: {res_get.text}"
        assert res_get.json()["title"] == "Senior Agentic AI Engineer"

        # 2. Update status
        res_status = client.patch(f"/api/jobs/{job_str_id}/status", json={"status": "applied"})
        assert res_status.status_code == 200, f"PATCH /api/jobs/{job_str_id}/status failed: {res_status.text}"
        assert res_status.json()["data"]["status"] == "applied"
        print("✅ PATCH /api/jobs/{id}/status passed")

        # 3. Update AI analysis
        res_ai = client.patch(
            f"/api/jobs/{job_str_id}/ai",
            json={
                "match_score": 92,
                "ai_summary": "Top-tier agentic engineering role.",
                "matched_skills": ["Python", "FastAPI"],
                "missing_skills": ["Robotics"],
            }
        )
        assert res_ai.status_code == 200, f"PATCH /api/jobs/{job_str_id}/ai failed: {res_ai.text}"
        assert res_ai.json()["data"]["match_score"] == 92
        print("✅ PATCH /api/jobs/{id}/ai passed")

    finally:
        # Cleanup
        repo.delete_job(job_id)
        print("✅ Job lifecycle tests passed")


def test_market_stats():
    """Test market aggregate stats endpoint."""
    res = client.get("/api/market/stats")
    assert res.status_code == 200, f"Expected 200, got {res.status_code}"
    data = res.json()
    assert "total_jobs" in data
    assert "avg_match_score" in data
    assert "top_skills" in data
    assert isinstance(data["top_skills"], list)
    print(f"✅ GET /api/market/stats passed (Total: {data['total_jobs']}, Top skills count: {len(data['top_skills'])})")


def test_market_keywords():
    """Test unique keywords retrieval."""
    res = client.get("/api/market/keywords")
    assert res.status_code == 200, f"Expected 200, got {res.status_code}"
    data = res.json()
    assert "keywords" in data
    print(f"✅ GET /api/market/keywords passed ({len(data['keywords'])} keywords)")


def test_cv_parse_text():
    """Test CV parsing from JSON text."""
    sample_cv = """
    Petur Ganchev
    Senior Software & AI Engineer
    5 years experience in building high-performance systems.
    Skills: Python, FastAPI, Docker, LangChain, LlamaIndex, PostgreSQL, RAG.
    Languages: Bulgarian, English.
    """
    res = client.post("/api/cv/parse-text", json={"text": sample_cv})
    assert res.status_code == 200, f"Expected 200, got {res.status_code}"
    data = res.json()
    assert data["success"] is True
    assert len(data["current_skills"]) > 0
    assert any("python" in s.lower() for s in data["current_skills"])
    print(f"✅ POST /api/cv/parse-text passed (Skills detected: {data['current_skills']})")


def test_cv_parse_form():
    """Test CV parsing with form data."""
    sample_cv = "Alex Johnson, Python Developer with 3 years experience. Docker, Git, SQL."
    res = client.post("/api/cv/parse", data={"text": sample_cv})
    assert res.status_code == 200, f"Expected 200, got {res.status_code}"
    data = res.json()
    assert data["success"] is True
    print("✅ POST /api/cv/parse passed")


def test_cover_letter():
    """Test cover letter generation endpoint."""
    payload = {
        "title": "Lead Agentic Systems Architect",
        "company": "DeepMind Innovations",
        "description": "Seeking an expert in autonomous agents, LangChain, tool calling, and robust LLM workflows."
    }
    # Test via /api/jobs/cover-letter
    res1 = client.post("/api/jobs/cover-letter", json=payload)
    assert res1.status_code == 200, f"Expected 200, got {res1.status_code}"
    data1 = res1.json()
    assert "cover_letter" in data1
    assert len(data1["cover_letter"]) > 10

    # Test via /api/cv/cover-letter
    res2 = client.post("/api/cv/cover-letter", json=payload)
    assert res2.status_code == 200, f"Expected 200, got {res2.status_code}"
    print("✅ POST /api/jobs/cover-letter & /api/cv/cover-letter passed")


def test_search_task_flow(monkeypatch):
    """Test starting search task and polling its status."""
    monkeypatch.setattr(
        "src.api.routers.search.DevBgScraper.search",
        lambda self, keywords, max_jobs=25: [],
    )
    start_res = client.post(
        "/api/search/start",
        json={
            "keywords": ["AI"],
            "sources": ["dev.bg"],
            "max_jobs": 1,
        }
    )
    assert start_res.status_code == 200, f"Expected 200, got {start_res.status_code}"
    task_data = start_res.json()
    assert "task_id" in task_data
    task_id = task_data["task_id"]
    assert task_data["status"] in ["pending", "running"]
    print(f"✅ POST /api/search/start passed (Task ID: {task_id})")

    # Poll status
    status_res = client.get(f"/api/search/status/{task_id}")
    assert status_res.status_code == 200, f"Expected 200, got {status_res.status_code}"
    status_data = status_res.json()
    assert status_data["task_id"] == task_id
    assert "progress" in status_data
    assert isinstance(status_data["logs"], list)
    print(f"✅ GET /api/search/status/{task_id} passed (Progress: {status_data['progress']}%)")

    # List tasks
    list_res = client.get("/api/search/tasks")
    assert list_res.status_code == 200
    assert list_res.json()["total"] >= 1
    print("✅ GET /api/search/tasks passed")


def test_settings_flow():
    """Test reading settings, updating settings, and verifying Gemini key."""
    # 1. GET /api/settings
    res = client.get("/api/settings")
    assert res.status_code == 200, f"Expected 200, got {res.status_code}"
    data = res.json()
    assert "gemini_model" in data
    assert "blacklist_title" in data
    assert "search_keywords" in data
    assert "ui_mode" in data
    assert "theme" in data
    assert "max_jobs_per_source" in data
    print(f"✅ GET /api/settings passed (UI Mode: {data['ui_mode']}, Theme: {data['theme']}, Max Jobs: {data['max_jobs_per_source']})")

    # 2. POST /api/settings
    update_res = client.post("/api/settings", json={
        "location": "Sofia, Bulgaria",
        "ui_mode": "simple",
        "theme": "dark",
        "max_jobs_per_source": 25,
    })
    # Offline (no Supabase) nothing can be persisted, so the API must not claim success.
    assert update_res.status_code == 500
    print("✅ POST /api/settings correctly reports that nothing was saved offline")

    # 3. POST /api/settings/verify-gemini
    verify_res = client.post("/api/settings/verify-gemini", json={"api_key": "invalid_test_key"})
    assert verify_res.status_code == 200
    verify_data = verify_res.json()
    assert verify_data["valid"] is False
    assert "Error" in verify_data["message"]

    verify_bg = client.post(
        "/api/settings/verify-gemini",
        json={"api_key": "invalid_test_key"},
        headers={"X-UI-Language": "bg"},
    )
    assert verify_bg.status_code == 200
    assert "Грешка" in verify_bg.json()["message"]
    print("✅ POST /api/settings/verify-gemini passed (Validation handled gracefully)")


def run_all_tests():
    print("=" * 60)
    print("🚀 Starting Job-Finder v2 FastAPI Endpoint Verification")
    print("=" * 60)

    test_root()
    test_health()
    test_jobs_list()
    test_job_lifecycle()
    test_market_stats()
    test_market_keywords()
    test_cv_parse_text()
    test_cv_parse_form()
    test_cover_letter()
    test_search_task_flow()
    test_settings_flow()

    print("=" * 60)
    print("🎉 All 11 test suites executed and passed successfully!")
    print("=" * 60)


if __name__ == "__main__":
    run_all_tests()

