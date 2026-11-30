"""
Pydantic v2 schemas for Job-Finder v2 REST API.
Defines strict request and response schemas for all endpoints.
"""
from typing import Optional, List, Dict, Any, Union, Literal
from datetime import datetime
from pydantic import BaseModel, Field, field_validator


class JobResponse(BaseModel):
    id: Optional[Union[int, str]] = None
    source: str = "other"
    job_id: str
    title: str
    company: str
    location: str
    url: str
    salary: Optional[str] = None
    posted_date: Optional[str] = None
    description: Optional[str] = ""
    scraped_at: Optional[str] = None
    status: str = "new"
    search_keyword: Optional[str] = None
    match_score: Optional[int] = None
    ai_summary: Optional[str] = None
    matched_skills: List[str] = Field(default_factory=list)
    missing_skills: List[str] = Field(default_factory=list)
    cover_letter: Optional[str] = None
    notified: Optional[bool] = False
    notified_at: Optional[str] = None
    updated_at: Optional[str] = None

    class Config:
        from_attributes = True


class JobListResponse(BaseModel):
    jobs: List[JobResponse]
    total: int


class JobStatusUpdate(BaseModel):
    status: str = Field(
        ...,
        description="New application status, e.g. new, saved, applied, interview, offer, rejected, archived"
    )


class JobAIAnalysisUpdate(BaseModel):
    match_score: int = Field(..., ge=0, le=100)
    ai_summary: str
    matched_skills: List[str] = Field(default_factory=list)
    missing_skills: List[str] = Field(default_factory=list)
    cover_letter: Optional[str] = None


class SearchRequest(BaseModel):
    keywords: Optional[List[str]] = Field(
        default=None,
        description="List of job keywords to search for (max 20 x 80 chars). If omitted, uses default settings."
    )
    sources: Optional[List[str]] = Field(
        default=None,
        description="List of portal sources (dev.bg, jobs.bg, linkedin, himalayas, euremotejobs, hackernews, remoteok, weworkremotely) or ['all']"
    )
    max_jobs: Optional[int] = Field(
        default=None,
        ge=1,
        le=100,
        description="Maximum number of positions to fetch per portal. If omitted, uses the saved setting."
    )
    clear_new: Optional[bool] = Field(
        default=False,
        description="Clear positions with status 'new' before scraping"
    )
    clear_all: Optional[bool] = Field(
        default=False,
        description="Clear all existing user positions before scraping"
    )

    @field_validator("keywords")
    @classmethod
    def _cap_keywords(cls, v: Optional[List[str]]) -> Optional[List[str]]:
        return cap_keywords(v) if v is not None else None


def cap_keywords(keywords: List[str]) -> List[str]:
    """Bounds scraper fan-out: at most 20 non-empty keywords of 80 chars each."""
    return [k.strip()[:80] for k in keywords if str(k).strip()][:20]


class SearchTaskStatusResponse(BaseModel):
    task_id: str
    status: str = Field(description="'pending' | 'running' | 'completed' | 'failed'")
    progress: int = Field(default=0, ge=0, le=100)
    logs: List[str] = Field(default_factory=list)
    jobs_found: int = 0
    error: Optional[str] = None
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class SearchTaskListResponse(BaseModel):
    tasks: List[SearchTaskStatusResponse]
    total: int


class CoverLetterRequest(BaseModel):
    job_id: Optional[Union[int, str]] = Field(
        default=None,
        description="ID of existing job in database. If provided, title, company, description are auto-filled."
    )
    title: Optional[str] = Field(default=None, description="Job title if not loaded from job_id")
    company: Optional[str] = Field(default=None, description="Company name if not loaded from job_id")
    description: Optional[str] = Field(default=None, description="Job description text if not loaded from job_id")
    profile_data: Optional[Dict[str, Any]] = Field(
        default=None,
        description="Optional custom candidate profile data overrides"
    )


class CoverLetterResponse(BaseModel):
    job_id: Optional[Union[int, str]] = None
    cover_letter: str
    success: bool = True


class CVParseResponse(BaseModel):
    name: Optional[str] = None
    current_title: Optional[str] = None
    summary: Optional[str] = None
    current_skills: List[str] = Field(default_factory=list)
    experience_years: Optional[int] = 0
    target_roles: List[str] = Field(default_factory=list)
    languages: List[str] = Field(default_factory=list)
    raw_text: Optional[str] = None
    success: bool = True


class CVTextParseRequest(BaseModel):
    text: str = Field(..., max_length=50_000, description="Raw CV plain text to parse")


class MarketSkillItem(BaseModel):
    skill: str
    count: int
    percentage: float


class MarketStatsResponse(BaseModel):
    total_jobs: int
    avg_match_score: float
    by_status: Dict[str, int] = Field(default_factory=dict)
    by_source: Dict[str, int] = Field(default_factory=dict)
    top_skills: List[MarketSkillItem] = Field(default_factory=list)


class MarketReportResponse(BaseModel):
    report: str
    generated_at: str


class MarketKeywordsResponse(BaseModel):
    keywords: List[str]


class HealthResponse(BaseModel):
    status: str
    version: str
    timestamp: str
    database: str


class StandardMessageResponse(BaseModel):
    success: bool
    message: str
    data: Optional[Any] = None


class SettingsResponse(BaseModel):
    gemini_api_key_masked: Optional[str] = None
    gemini_model: str = "antigravity-preview-latest"
    available_models: List[str] = Field(default_factory=list)
    blacklist_title: List[str] = Field(default_factory=list)
    blacklist_companies: List[str] = Field(default_factory=list)
    search_keywords: List[str] = Field(default_factory=list)
    active_sources: List[str] = Field(default_factory=list)
    max_jobs_per_source: int = 25
    location: str = "Bulgaria"
    remote_location: str = "Worldwide"
    roadmap_progress: Dict[str, Any] = Field(default_factory=dict)
    ui_mode: str = "simple"
    theme: str = "dark"


class SettingsUpdateRequest(BaseModel):
    gemini_api_key: Optional[str] = None
    gemini_model: Optional[str] = None
    blacklist_title: Optional[List[str]] = None
    blacklist_companies: Optional[List[str]] = None
    search_keywords: Optional[List[str]] = None
    active_sources: Optional[List[str]] = None
    max_jobs_per_source: Optional[int] = None
    location: Optional[str] = None
    remote_location: Optional[str] = None
    roadmap_progress: Optional[Dict[str, Any]] = None
    ui_mode: Optional[str] = None
    theme: Optional[str] = None


class GeminiVerifyRequest(BaseModel):
    api_key: str = Field("", description="Key to verify; empty = the user's saved key")


class GeminiVerifyResponse(BaseModel):
    valid: bool
    models: List[str] = Field(default_factory=list)
    message: str


class InboundEmailRequest(BaseModel):
    content: str = Field(..., description="Raw text, markdown, or HTML from the Jobs.bg email digest")
    format: Optional[str] = Field("text", description="Format: 'text', 'markdown', or 'html'")


class InboundEmailResponse(BaseModel):
    success: bool
    parsed_count: int
    saved_count: int
    message: str
    sample_jobs: List[Dict[str, Any]] = Field(default_factory=list)


class RecomputeSkillsResponse(BaseModel):
    updated: int
    total: int


class BackfillBatchRequest(BaseModel):
    jobs: List[Dict[str, Any]] = Field(..., description="List of raw job objects extracted from Jobs.bg")





class KeywordSuggestRequest(BaseModel):
    current_role: Optional[str] = Field(default=None, max_length=200)
    experience: Optional[Literal["0-1", "1-3", "3-5", "5-10", "10+"]] = None
    goal: Optional[str] = Field(default=None, max_length=1000)
    likes: Optional[str] = Field(default=None, max_length=500)
    avoid: Optional[str] = Field(default=None, max_length=500)
    work_mode: Optional[Literal["remote", "hybrid", "office", "any"]] = None
    city: Optional[str] = Field(default=None, max_length=100)


class KeywordSuggestion(BaseModel):
    text: str
    reason: str = ""


class KeywordSuggestResponse(BaseModel):
    keywords: List[KeywordSuggestion] = Field(default_factory=list, max_length=10)
    exclude_titles: List[KeywordSuggestion] = Field(default_factory=list, max_length=5)
