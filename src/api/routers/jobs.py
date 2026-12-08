"""
Jobs router for Job-Finder v2.
Handles listing, filtering, status updates, AI analysis updates, and job management.
"""
from typing import Optional, List, Union
from fastapi import APIRouter, Depends, HTTPException, Query, status

from src.api.rate_limit import rate_limit
from src.api.schemas import (
    JobResponse,
    JobListResponse,
    JobStatusUpdate,
    JobAIAnalysisUpdate,
    StandardMessageResponse,
    CoverLetterRequest,
    CoverLetterResponse,
    InboundEmailRequest,
    InboundEmailResponse,
    BackfillBatchRequest,
    RecomputeSkillsResponse,
)
from src.api.dependencies import (
    get_repo, get_analyzer, verify_ingest_secret, get_ui_lang,
    get_current_user_required, get_user_settings_client,
)
from src.database.models import ApplicationStatus
from src.database.repository import get_repository
from src.scrapers.dev_bg import safe_job_url
from src.scrapers.email_digest_parser import JobsBgEmailParser, batch_categorize_jobs, classify_job_rule_based

router = APIRouter()


@router.get("", response_model=JobListResponse, summary="List jobs with optional filters")
def list_jobs(
    status: Optional[str] = Query(None, description="Filter by status (new, saved, applied, etc.)"),
    min_score: Optional[int] = Query(None, ge=0, le=100, description="Minimum AI match score"),
    source: Optional[str] = Query(None, description="Filter by source (dev.bg, jobs.bg, linkedin, etc.)"),
    search_keyword: Optional[str] = Query(None, description="Filter by search keyword"),
    limit: int = Query(200, ge=1, le=1000, description="Maximum number of positions to retrieve"),
    repo = Depends(get_repo),
):
    """
    Retrieve job positions. If user is authenticated, returns personalized user_jobs
    with scores, statuses and notes. Otherwise, returns public catalog jobs.
    """
    try:
        jobs = repo.get_all_jobs(
            status=status,
            min_score=min_score,
            source=source,
            search_keyword=search_keyword,
            limit=limit,
        )
        job_responses = [
            JobResponse(
                id=j.id,
                source=str(j.source),
                job_id=str(j.job_id),
                title=j.title,
                company=j.company,
                location=j.location,
                url=j.url,
                salary=j.salary,
                posted_date=j.posted_date,
                description=j.description,
                scraped_at=j.scraped_at,
                updated_at=j.updated_at,
                status=str(j.status.value if hasattr(j.status, "value") else j.status),
                search_keyword=j.search_keyword,
                match_score=j.match_score,
                ai_summary=j.ai_summary,
                matched_skills=j.matched_skills or [],
                missing_skills=j.missing_skills or [],
                cover_letter=j.cover_letter,
                notified=bool(j.notified),
                notified_at=j.notified_at,
            )
            for j in jobs
        ]
        return JobListResponse(jobs=job_responses, total=len(job_responses))
    except Exception as e:
        print(f"⚠️ Error retrieving jobs: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Error retrieving jobs."
        )


@router.get("/{job_id}", response_model=JobResponse, summary="Get job details by ID")
def get_job(
    job_id: str,
    repo = Depends(get_repo),
):
    """Retrieve single job details by its database ID."""
    job = repo.get_job_by_id(job_id)
    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Job with ID '{job_id}' not found."
        )
    return JobResponse(
        id=job.id,
        source=str(job.source),
        job_id=str(job.job_id),
        title=job.title,
        company=job.company,
        location=job.location,
        url=job.url,
        salary=job.salary,
        posted_date=job.posted_date,
        description=job.description,
        scraped_at=job.scraped_at,
        updated_at=job.updated_at,
        status=str(job.status.value if hasattr(job.status, "value") else job.status),
        search_keyword=job.search_keyword,
        match_score=job.match_score,
        ai_summary=job.ai_summary,
        matched_skills=job.matched_skills or [],
        missing_skills=job.missing_skills or [],
        cover_letter=job.cover_letter,
        notified=bool(job.notified),
        notified_at=job.notified_at,
    )


@router.patch("/{job_id}/status", response_model=StandardMessageResponse, summary="Update job application status")
def update_job_status(
    job_id: str,
    payload: JobStatusUpdate,
    repo = Depends(get_repo),
):
    """
    Update application status (e.g. new -> applied, saved, interview, offer, rejected).
    """
    valid_statuses = [s.value for s in ApplicationStatus]
    status_lower = payload.status.lower()
    if status_lower not in valid_statuses:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid status '{payload.status}'. Allowed: {', '.join(valid_statuses)}"
        )

    success = repo.update_status(job_id=job_id, status=ApplicationStatus(status_lower))
    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to update status. Ensure user is authenticated or job exists."
        )
    return StandardMessageResponse(
        success=True,
        message=f"Job {job_id} status updated to {status_lower}.",
        data={"job_id": job_id, "status": status_lower}
    )


@router.patch("/{job_id}/ai", response_model=StandardMessageResponse, summary="Update AI match analysis for a job")
def update_job_ai_analysis(
    job_id: str,
    payload: JobAIAnalysisUpdate,
    repo = Depends(get_repo),
):
    """Updates AI match score, summary, and skills for a specific position."""
    success = repo.update_ai_analysis(
        job_id=job_id,
        match_score=payload.match_score,
        ai_summary=payload.ai_summary,
        matched_skills=payload.matched_skills,
        missing_skills=payload.missing_skills,
        cover_letter=payload.cover_letter,
    )
    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to update AI analysis. Ensure user is authenticated."
        )
    return StandardMessageResponse(
        success=True,
        message=f"AI analysis for job {job_id} updated successfully.",
        data={"job_id": job_id, "match_score": payload.match_score}
    )


@router.post("/recompute-skills", response_model=RecomputeSkillsResponse, summary="Recompute skill coverage without AI", dependencies=[Depends(rate_limit("recompute_skills", 10, 600))])
def recompute_skills(user=Depends(get_current_user_required), repo=Depends(get_repo)):
    from src.intelligence.skills import canonical_skills, reconcile

    profile, progress = {}, {}
    client = get_user_settings_client(user.get("access_token"))
    if client:
        try:
            res = client.table("user_settings").select("profile_data, roadmap_progress").eq("user_id", str(user["id"])).limit(1).execute()
            if res.data:
                profile = res.data[0].get("profile_data") or {}
                progress = res.data[0].get("roadmap_progress") or {}
        except Exception as e:
            print(f"⚠️ Error fetching user settings for skills: {e}")
    canonical = canonical_skills(profile, progress)
    if not canonical:
        raise HTTPException(status_code=400, detail="Add skills to your profile first.")

    jobs = [j for j in repo.get_all_jobs(limit=1000) if j.matched_skills or j.missing_skills]
    updated = 0
    for j in jobs:
        old_m, old_x = list(j.matched_skills or []), list(j.missing_skills or [])
        new_m, new_x = reconcile(old_m, old_x, canonical)
        if (new_m, new_x) != (old_m, old_x) and repo.update_skill_coverage(j.id, new_m, new_x):
            updated += 1
    return RecomputeSkillsResponse(updated=updated, total=len(jobs))


@router.post("/cover-letter", response_model=CoverLetterResponse, summary="Generate tailored cover letter", dependencies=[Depends(rate_limit("cover_letter", 30, 3600))])
def generate_cover_letter(
    payload: CoverLetterRequest,
    repo = Depends(get_repo),
    analyzer = Depends(get_analyzer),
    lang: str = Depends(get_ui_lang),
):
    """
    Generates a tailored cover letter using Google Gemini AI.
    Can supply either an existing job_id or explicit title, company, description.
    """
    title = payload.title
    company = payload.company
    description = payload.description

    if payload.job_id:
        job = repo.get_job_by_id(payload.job_id)
        if job:
            title = title or job.title
            company = company or job.company
            description = description or job.description

    if not title or not company:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Job title and company name are required to generate a cover letter."
        )

    if payload.profile_data is not None:
        analyzer.profile = payload.profile_data

    letter = analyzer.generate_full_cover_letter(
        title=title,
        company=company,
        description=description or "",
        language=lang,
    )

    if payload.job_id and letter:
        try:
            repo.update_cover_letter(job_id=payload.job_id, cover_letter=letter)
        except Exception as e:
            print(f"⚠️ Failed to persist cover letter for job {payload.job_id}: {e}")

    return CoverLetterResponse(
        job_id=payload.job_id,
        cover_letter=letter,
        success=True
    )


@router.delete("/{job_id}", response_model=StandardMessageResponse, summary="Delete job from user's list")
def delete_job(
    job_id: str,
    repo = Depends(get_repo),
):
    """Removes a position from the user's dashboard."""
    success = repo.delete_job(job_id)
    return StandardMessageResponse(
        success=success,
        message=f"Job {job_id} removed." if success else f"Could not remove job {job_id}.",
        data={"job_id": job_id}
    )


@router.delete("", response_model=StandardMessageResponse, summary="Delete all or new jobs")
def delete_all_jobs(
    only_new: bool = Query(False, description="If true, deletes only jobs with status 'new'"),
    repo = Depends(get_repo),
):
    """Bulk clears positions for the authenticated user."""
    count = repo.delete_all_jobs(only_new=only_new)
    return StandardMessageResponse(
        success=True,
        message=f"Deleted {count} positions.",
        data={"deleted_count": count, "only_new": only_new}
    )


@router.post("/import-catalog", response_model=StandardMessageResponse, summary="Import catalog jobs to user")
def import_catalog_jobs(
    limit: int = Query(100, ge=1, le=500),
    repo = Depends(get_repo),
):
    """Links global catalog jobs to the authenticated user's workspace."""
    if hasattr(repo, "import_catalog_jobs_to_user"):
        count = repo.import_catalog_jobs_to_user(limit=limit)
        return StandardMessageResponse(
            success=True,
            message=f"Imported {count} jobs from the global catalog.",
            data={"imported_count": count}
        )
    return StandardMessageResponse(
        success=True,
        message="Local repository does not require catalog import.",
        data={"imported_count": 0}
    )


@router.post("/inbound-email", response_model=InboundEmailResponse, summary="Ingest Jobs.bg daily digest from email")
def ingest_jobs_bg_email(
    request: InboundEmailRequest,
    _auth: bool = Depends(verify_ingest_secret),
):
    """
    Webhook receiving email digest content from Jobs.bg.
    Parses job listings, classifies them using dedicated Gemini AI key,
    and inserts into the master public.jobs_bg database.
    """
    repo = get_repository()
    fmt = (request.format or "text").lower()
    if fmt == "eml":
        parsed_jobs = JobsBgEmailParser.parse_eml(request.content)
    elif fmt == "html" or "<html" in request.content.lower():
        parsed_jobs = JobsBgEmailParser.parse_html(request.content)
    else:
        parsed_jobs = JobsBgEmailParser.parse_markdown_or_text(request.content)

    if not parsed_jobs:
        return InboundEmailResponse(
            success=False,
            parsed_count=0,
            saved_count=0,
            message="No job listings found in the provided email content.",
            sample_jobs=[]
        )

    # Classify with dedicated Gemini key
    classified_jobs = batch_categorize_jobs(parsed_jobs)

    # Upsert to jobs_bg catalog
    saved = repo.upsert_jobs_bg(classified_jobs)

    return InboundEmailResponse(
        success=True,
        parsed_count=len(parsed_jobs),
        saved_count=saved,
        message=f"Successfully parsed {len(parsed_jobs)} jobs and upserted {saved} into jobs_bg.",
        sample_jobs=[
            {"title": j["title"], "company": j["company"], "category": j.get("category"), "url": j["url"]}
            for j in classified_jobs[:5]
        ]
    )


@router.post("/backfill-batch", response_model=StandardMessageResponse, summary="Ingest batch of jobs into jobs_bg (Zero AI tokens)")
def backfill_jobs_batch(
    request: BackfillBatchRequest,
    _auth: bool = Depends(verify_ingest_secret),
):
    """
    Directly ingests a batch of raw jobs (from browser console, userscript, or local worker)
    into public.jobs_bg using zero-token NLP classification.
    """
    repo = get_repository()
    if not request.jobs:
        return StandardMessageResponse(success=True, message="No jobs provided.", data={"saved_count": 0})

    valid_jobs = []
    for j in request.jobs:
        raw_url = str(j.get("url") or "").strip()
        valid_url = safe_job_url(raw_url, "https://www.jobs.bg/", "jobs.bg") if raw_url else None
        if not valid_url:
            continue
        j["url"] = valid_url
        if not j.get("category"):
            j["category"] = classify_job_rule_based(j.get("title", ""), j.get("description", ""), j.get("skills"))
        valid_jobs.append(j)

    if not valid_jobs:
        return StandardMessageResponse(success=True, message="No valid jobs provided.", data={"saved_count": 0})

    saved = repo.upsert_jobs_bg(valid_jobs)
    return StandardMessageResponse(
        success=True,
        message=f"Successfully upserted {saved} positions into jobs_bg catalog.",
        data={"saved_count": saved}
    )


