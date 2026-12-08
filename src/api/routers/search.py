"""
Search and Scraping router for Job-Finder v2.
Manages asynchronous scraping tasks, live progress tracking, and log streaming.
"""
import os
import threading
import uuid
from datetime import datetime
from typing import Dict, Any, Optional, List
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status

from src.api.schemas import (
    cap_keywords,
    SearchRequest,
    SearchTaskStatusResponse,
    SearchTaskListResponse,
    StandardMessageResponse,
)
from src.api.dependencies import (
    get_current_user_required,
    get_supabase_client,
    get_ui_lang,
    get_user_settings_client,
)
from src.api.i18n import msg
from src.database.repository import get_repository
from src.intelligence.gemini_analyzer import GeminiJobAnalyzer
from src.scrapers.dev_bg import DevBgScraper
from src.scrapers.linkedin import LinkedInScraper
from src.scrapers.euremotejobs import EURemoteJobsScraper
from src.scrapers.hackernews import HackerNewsScraper
from src.scrapers.himalayas import HimalayasScraper
from src.scrapers.remoteok import RemoteOKScraper
from src.scrapers.weworkremotely import WeWorkRemotelyScraper

router = APIRouter()

# In-memory storage for active search tasks
TASK_REGISTRY: Dict[str, Dict[str, Any]] = {}
_START_LOCK = threading.RLock()
# A task with no progress for this long no longer blocks new searches (e.g. a hung scraper).
ACTIVE_TASK_STALE_SECONDS = 15 * 60
# Finished tasks stay pollable this long, then leave memory (Supabase scrape_tasks keeps them).
FINISHED_TASK_TTL_SECONDS = 60 * 60
MAX_TASK_LOGS = 200


def _evict_finished_tasks() -> None:
    now = datetime.now()
    with _START_LOCK:
        for task_id, t in list(TASK_REGISTRY.items()):
            if t.get("status") not in ("pending", "running") and (
                now - datetime.fromisoformat(t["updated_at"])
            ).total_seconds() > FINISHED_TASK_TTL_SECONDS:
                TASK_REGISTRY.pop(task_id, None)


def _has_active_task(user_id: str) -> bool:
    now = datetime.now()
    with _START_LOCK:
        return any(
            t.get("user_id") == user_id
            and t.get("status") in ("pending", "running")
            and (now - datetime.fromisoformat(t["updated_at"])).total_seconds() < ACTIVE_TASK_STALE_SECONDS
            for t in TASK_REGISTRY.values()
        )


DEFAULT_SEARCH_SOURCES = ["dev_bg", "jobs_bg", "linkedin", "euremotejobs", "hackernews", "himalayas", "remoteok", "weworkremotely"]


def _update_task(
    task_id: str,
    status_str: Optional[str] = None,
    progress: Optional[int] = None,
    log_msg: Optional[str] = None,
    jobs_found: Optional[int] = None,
    error: Optional[str] = None,
    user_id: Optional[str] = None,
    access_token: Optional[str] = None,
):
    """Synchronizes task state in memory and optionally in Supabase."""
    now_str = datetime.now().isoformat()
    with _START_LOCK:
        task = TASK_REGISTRY.setdefault(task_id, {
            "task_id": task_id,
            "status": "pending",
            "progress": 0,
            "logs": [],
            "jobs_found": 0,
            "error": None,
            "created_at": now_str,
            "updated_at": now_str,
            "user_id": user_id,
        })

        if status_str:
            task["status"] = status_str
        if progress is not None:
            task["progress"] = max(0, min(100, progress))
        if log_msg:
            task["logs"].append(f"[{datetime.now().strftime('%H:%M:%S')}] {log_msg}")
            del task["logs"][:-MAX_TASK_LOGS]
        if jobs_found is not None:
            task["jobs_found"] = jobs_found
        if error is not None:
            task["error"] = error
        task["updated_at"] = now_str
        snapshot = {
            "task_id": task_id,
            "user_id": user_id,
            "status": task["status"],
            "progress": task["progress"],
            "logs": list(task["logs"][-50:]),
            "jobs_found": task["jobs_found"],
            "updated_at": now_str,
        }

    client = get_supabase_client()
    if client and user_id:
        try:
            if access_token:
                client.postgrest.auth(access_token)
            client.table("scrape_tasks").upsert(snapshot, on_conflict="task_id").execute()
        except Exception:
            pass


def _load_user_settings(user_id: Optional[str], access_token: Optional[str]) -> Dict[str, Any]:
    client = get_user_settings_client(access_token)
    if not (client and user_id):
        return {}
    try:
        res = client.table("user_settings").select("*").eq("user_id", str(user_id)).limit(1).execute()
        if res.data:
            return res.data[0]
    except Exception as e:
        print(f"⚠️ Error fetching user settings for search: {e}")
    return {}


def execute_search_job(
    task_id: str,
    request: SearchRequest,
    user_id: Optional[str],
    access_token: Optional[str],
    language: str = "en",
):
    """Runs the search and guarantees the task ends in a terminal state (it gates new searches)."""
    try:
        _run_search_job(task_id, request, user_id, access_token, language)
    except Exception as e:
        print(f"⚠️ Search task {task_id} crashed: {e}")
        _update_task(
            task_id,
            status_str="failed",
            error=msg(language, "Search stopped due to an internal error.", "Търсенето прекъсна поради вътрешна грешка."),
            user_id=user_id,
            access_token=access_token,
        )
    finally:
        with _START_LOCK:
            still_active = TASK_REGISTRY.get(task_id, {}).get("status") in ("pending", "running")
        if still_active:
            _update_task(
                task_id,
                status_str="failed",
                error=msg(language, "Search ended unexpectedly.", "Търсенето приключи неочаквано."),
                user_id=user_id,
                access_token=access_token,
            )


def _run_search_job(
    task_id: str,
    request: SearchRequest,
    user_id: Optional[str],
    access_token: Optional[str],
    language: str = "en",
):
    """
    Background worker that runs the multi-portal scraper pipeline.
    """
    _update_task(
        task_id,
        status_str="running",
        progress=5,
        log_msg=msg(language, "🚀 Starting background search task...", "🚀 Стартиране на фоновата задача за търсене..."),
        user_id=user_id,
        access_token=access_token,
    )

    repo = get_repository(user_id=user_id, access_token=access_token)
    db_settings = _load_user_settings(user_id, access_token)

    user_key = db_settings.get("gemini_api_key")
    user_model = db_settings.get("gemini_model")
    user_profile = db_settings.get("profile_data")
    user_keywords = db_settings.get("keywords") or []
    user_sources = db_settings.get("sources")
    rp = db_settings.get("roadmap_progress")
    ui_prefs = rp.get("_ui_preferences", {}) if isinstance(rp, dict) else {}
    user_max_jobs = db_settings.get("max_jobs_per_source") or ui_prefs.get("max_jobs_per_source")
    user_blacklist_titles = db_settings.get("blacklist_titles") or []
    user_blacklist_companies = db_settings.get("blacklist_companies") or []

    keywords = cap_keywords(request.keywords or user_keywords)
    if not keywords:
        _update_task(
            task_id,
            status_str="failed",
            error=msg(language, "Add at least one keyword to scan.", "Добави поне една ключова дума, за да сканираш."),
            user_id=user_id,
            access_token=access_token,
        )
        return

    if request.clear_all:
        cnt = repo.delete_all_jobs(only_new=False)
        _update_task(
            task_id,
            log_msg=msg(language, f"🗑️ Cleared {cnt} existing positions from the list.", f"🗑️ Изчистени {cnt} съществуващи позиции от списъка."),
            user_id=user_id,
            access_token=access_token,
        )
    elif request.clear_new:
        cnt = repo.delete_all_jobs(only_new=True)
        _update_task(
            task_id,
            log_msg=msg(language, f"🗑️ Cleared {cnt} positions with status 'new'.", f"🗑️ Изчистени {cnt} позиции със статус 'нови'."),
            user_id=user_id,
            access_token=access_token,
        )

    max_jobs = max(1, min(int(request.max_jobs or user_max_jobs or 15), 100))

    if request.sources and "all" not in request.sources:
        active_sources = request.sources
    elif request.sources and "all" in request.sources:
        active_sources = list(DEFAULT_SEARCH_SOURCES)
    elif isinstance(user_sources, dict):
        active_sources = [k for k, v in user_sources.items() if v]
    elif isinstance(user_sources, list):
        active_sources = list(user_sources)
    else:
        active_sources = list(DEFAULT_SEARCH_SOURCES)

    normalized_sources = set()
    for s in active_sources:
        s_clean = str(s).strip().lower()
        normalized_sources.add(s_clean)
        normalized_sources.add(s_clean.replace(".", "_"))
        normalized_sources.add(s_clean.replace("_", "."))

    _update_task(
        task_id,
        progress=10,
        log_msg=msg(
            language,
            f"📋 Active sources: {', '.join(active_sources)} | Keywords: {', '.join(keywords)}",
            f"📋 Активни източници: {', '.join(active_sources)} | Ключови думи: {', '.join(keywords)}",
        ),
        user_id=user_id,
        access_token=access_token,
    )

    page = None
    scrapers = []
    if "dev.bg" in normalized_sources or "dev_bg" in normalized_sources:
        scrapers.append(DevBgScraper(page))
    if "linkedin" in normalized_sources:
        scrapers.append(LinkedInScraper(page))
    if "euremotejobs" in normalized_sources or "eu_remote_jobs" in normalized_sources:
        scrapers.append(EURemoteJobsScraper(page))
    if "hackernews" in normalized_sources or "hacker_news" in normalized_sources:
        scrapers.append(HackerNewsScraper(page))
    if "himalayas" in normalized_sources:
        scrapers.append(HimalayasScraper(page))
    if "remoteok" in normalized_sources:
        scrapers.append(RemoteOKScraper(page))
    if "weworkremotely" in normalized_sources:
        scrapers.append(WeWorkRemotelyScraper(page))

    from src.settings_manager import SettingsManager

    effective_bl_titles = [
        str(w).strip().lower()
        for w in SettingsManager.effective_blacklist(
            [str(w) for w in user_blacklist_titles if str(w).strip()],
            keywords,
        )
        if str(w).strip()
    ]
    effective_bl_companies = [str(c).strip().lower() for c in user_blacklist_companies if str(c).strip()]

    def _is_excluded(title: str, company: str = "") -> bool:
        t_low = (title or "").lower()
        c_low = (company or "").lower()
        return any(w in t_low for w in effective_bl_titles) or any(c in c_low for c in effective_bl_companies)

    for scraper in scrapers:
        # Always set _base_blacklist_titles too: set_search_context() recomputes blacklist_titles from it.
        scraper._base_blacklist_titles = [str(w) for w in user_blacklist_titles if str(w).strip()]
        scraper.blacklist_titles = list(effective_bl_titles)
        scraper.blacklist_companies = list(effective_bl_companies)
        if db_settings.get("location"):
            scraper.location = db_settings["location"]
        if db_settings.get("remote_location"):
            scraper.remote_location = db_settings["remote_location"]

    new_jobs = []
    total_found = 0

    if "jobs.bg" in normalized_sources or "jobs_bg" in normalized_sources:
        _update_task(
            task_id,
            log_msg=msg(language, "🔍 Searching jobs.bg catalog...", "🔍 Търсене в каталога на jobs.bg..."),
            user_id=user_id,
            access_token=access_token,
        )
        try:
            bg_jobs = repo.search_jobs_bg(keywords=keywords, limit=max_jobs * 2)
            bg_added = 0
            bg_skipped = 0
            for job in bg_jobs:
                if bg_added >= max_jobs:
                    break
                if _is_excluded(job.title, job.company):
                    continue
                if repo.user_has_job(job.url):
                    bg_skipped += 1
                    continue
                job_db_id = repo.add_job(job)
                if job_db_id:
                    job.id = job_db_id
                    new_jobs.append(job)
                    total_found += 1
                    bg_added += 1
                    _update_task(
                        task_id,
                        jobs_found=total_found,
                        log_msg=f"   ✨ jobs.bg: {job.title} @ {job.company}",
                        user_id=user_id,
                        access_token=access_token,
                    )
            if bg_added > 0:
                _update_task(
                    task_id,
                    log_msg=msg(language, f"   ✅ jobs.bg: Added {bg_added} positions from catalog.", f"   ✅ jobs.bg: Добавени {bg_added} позиции от каталога."),
                    user_id=user_id,
                    access_token=access_token,
                )
            elif bg_skipped > 0:
                _update_task(
                    task_id,
                    log_msg=msg(language, f"   ℹ️ jobs.bg: All {bg_skipped} matching positions are already in your list.", f"   ℹ️ jobs.bg: Всички {bg_skipped} съответстващи позиции вече са в списъка ви."),
                    user_id=user_id,
                    access_token=access_token,
                )
            else:
                _update_task(
                    task_id,
                    log_msg=msg(language, "   ℹ️ jobs.bg: No positions found in catalog for these keywords.", "   ℹ️ jobs.bg: Няма намерени позиции в каталога за тези ключови думи."),
                    user_id=user_id,
                    access_token=access_token,
                )
        except Exception as e:
            print(f"⚠️ jobs.bg catalog search failed ({task_id}): {e}")
            _update_task(
                task_id,
                log_msg=msg(language, "   ⚠️ Error searching jobs.bg catalog.", "   ⚠️ Грешка при търсене в каталога на jobs.bg."),
                user_id=user_id,
                access_token=access_token,
            )

    step_increment = 60 / max(1, len(scrapers) if scrapers else 1)
    current_prog = 15.0

    try:
        for scraper in scrapers:
            _update_task(
                task_id,
                log_msg=msg(language, f"🔍 Crawling {scraper.name}...", f"🔍 Обхождане на {scraper.name}..."),
                user_id=user_id,
                access_token=access_token,
            )
            try:
                found = scraper.search(keywords=keywords, max_jobs=max_jobs)
                scraper_added = 0
                scraper_skipped = 0
                for job in found:
                    if repo.user_has_job(job.url):
                        scraper_skipped += 1
                        continue

                    if not repo.exists(job.url):
                        details = scraper.extract_job_details(job.url)
                        if details.get("expired"):
                            scraper_skipped += 1
                            continue
                        if details.get("description"):
                            job.description = details["description"]
                        if details.get("company"):
                            job.company = details["company"]
                        if details.get("salary"):
                            job.salary = details["salary"]
                        if details.get("posted_date"):
                            job.posted_date = details["posted_date"]

                    job_db_id = repo.add_job(job)
                    if job_db_id:
                        job.id = job_db_id
                        new_jobs.append(job)
                        total_found += 1
                        scraper_added += 1
                        _update_task(
                            task_id,
                            jobs_found=total_found,
                            log_msg=msg(language, f"   ✨ Found: {job.title} @ {job.company}", f"   ✨ Намерена: {job.title} @ {job.company}"),
                            user_id=user_id,
                            access_token=access_token,
                        )

                if len(found) == 0:
                    last_err = getattr(scraper, "last_error", None)
                    if last_err:
                        _update_task(
                            task_id,
                            log_msg=msg(language, f"   ⚠️ {scraper.name}: 0 new positions. {last_err}.", f"   ⚠️ {scraper.name}: 0 нови позиции. {last_err}."),
                            user_id=user_id,
                            access_token=access_token,
                        )
                        if "DataDome" in last_err or "Cloudflare" in last_err or "Datacenter" in last_err:
                            _update_task(
                                task_id,
                                log_msg=msg(
                                    language,
                                    f"   💡 {scraper.name}: Protection blocks cloud hosts (Render). Run the local worker ('python run.py --search') from your home computer — it syncs automatically with Supabase!",
                                    f"   💡 {scraper.name}: Защитата блокира облачни хостинги (Render). Стартирайте локалния уъркър ('python run.py --search') от домашния си компютър – той синхронизира автоматично с Supabase!",
                                ),
                                user_id=user_id,
                                access_token=access_token,
                            )
                    else:
                        _update_task(
                            task_id,
                            log_msg=msg(
                                language,
                                f"   ℹ️ {scraper.name}: 0 new positions (no results found for the given filters).",
                                f"   ℹ️ {scraper.name}: 0 нови позиции (няма намерени резултати за зададените филтри).",
                            ),
                            user_id=user_id,
                            access_token=access_token,
                        )
                elif scraper_added == 0 and scraper_skipped > 0:
                    _update_task(
                        task_id,
                        log_msg=msg(
                            language,
                            f"   ℹ️ {scraper.name}: All {scraper_skipped} found positions are already in your catalog (skipped as duplicates).",
                            f"   ℹ️ {scraper.name}: Всички {scraper_skipped} намерени позиции вече са в каталога ви (пропуснати като дубликати).",
                        ),
                        user_id=user_id,
                        access_token=access_token,
                    )
                elif scraper_skipped > 0:
                    _update_task(
                        task_id,
                        log_msg=msg(
                            language,
                            f"   ✅ {scraper.name}: {scraper_added} new added ({scraper_skipped} existing skipped).",
                            f"   ✅ {scraper.name}: {scraper_added} нови добавени ({scraper_skipped} съществуващи пропуснати).",
                        ),
                        user_id=user_id,
                        access_token=access_token,
                    )
                else:
                    _update_task(
                        task_id,
                        log_msg=msg(
                            language,
                            f"   ✅ {scraper.name}: {scraper_added} new positions added successfully.",
                            f"   ✅ {scraper.name}: {scraper_added} нови позиции успешно добавени.",
                        ),
                        user_id=user_id,
                        access_token=access_token,
                    )

            except Exception as scraper_err:
                print(f"⚠️ Scraper {scraper.name} failed ({task_id}): {scraper_err}")
                _update_task(
                    task_id,
                    log_msg=msg(language, f"⚠️ Error with {scraper.name}.", f"⚠️ Грешка при {scraper.name}."),
                    user_id=user_id,
                    access_token=access_token,
                )

            current_prog += step_increment
            _update_task(task_id, progress=int(current_prog), user_id=user_id, access_token=access_token)

        if new_jobs:
            _update_task(
                task_id,
                progress=80,
                log_msg=msg(language, f"🧠 AI scoring {len(new_jobs)} new jobs with Gemini...", f"🧠 AI Оценка на {len(new_jobs)} нови обяви с Gemini..."),
                user_id=user_id,
                access_token=access_token,
            )
            analyzer = GeminiJobAnalyzer(
                api_key=user_key,
                model_name=user_model,
                profile_data=user_profile,
                use_local_fallback=False,
                roadmap_progress=db_settings.get("roadmap_progress") or {},
            )
            batch_size = 8
            for i in range(0, len(new_jobs), batch_size):
                batch = new_jobs[i:i + batch_size]
                batch_payload = [
                    {
                        "job_id": j.job_id,
                        "title": j.title,
                        "company": j.company,
                        "location": j.location,
                        "description": j.description,
                    }
                    for j in batch
                ]
                try:
                    analysis_res = analyzer.analyze_jobs_batch(batch_payload, language)
                    for j in batch:
                        res = analysis_res.get(j.job_id, {})
                        score = res.get("match_score", 50)
                        repo.update_ai_analysis(
                            job_id=j.id,
                            match_score=score,
                            ai_summary=res.get("ai_summary", ""),
                            matched_skills=res.get("matched_skills", []),
                            missing_skills=res.get("missing_skills", []),
                            cover_letter=res.get("cover_letter", ""),
                        )
                        _update_task(
                            task_id,
                            log_msg=msg(language, f"   📊 Match {score}%: {j.title} @ {j.company}", f"   📊 Мач {score}%: {j.title} @ {j.company}"),
                            user_id=user_id,
                            access_token=access_token,
                        )
                except Exception as ai_err:
                    print(f"⚠️ AI analysis failed ({task_id}): {ai_err}")
                    _update_task(
                        task_id,
                        log_msg=msg(language, "⚠️ Error during AI analysis.", "⚠️ Грешка при AI анализ."),
                        user_id=user_id,
                        access_token=access_token,
                    )

        _update_task(
            task_id,
            status_str="completed",
            progress=100,
            log_msg=msg(
                language,
                f"🎉 Search completed successfully! Added {total_found} new jobs.",
                f"🎉 Търсенето приключи успешно! Добавени {total_found} нови обяви.",
            ),
            jobs_found=total_found,
            user_id=user_id,
            access_token=access_token,
        )

    except Exception as e:
        print(f"⚠️ Search task {task_id} failed: {e}")
        _update_task(
            task_id,
            status_str="failed",
            error=msg(language, "Search failed due to an internal error.", "Търсенето се провали поради вътрешна грешка."),
            log_msg=msg(language, "❌ Fatal error during search.", "❌ Фатална грешка при търсенето."),
            user_id=user_id,
            access_token=access_token,
        )


@router.post("/start", response_model=SearchTaskStatusResponse, summary="Start background job search")
def start_search(
    request: SearchRequest,
    background_tasks: BackgroundTasks,
    user: Dict[str, Any] = Depends(get_current_user_required),
    lang: str = Depends(get_ui_lang),
):
    """
    Starts an autonomous scraping session in the background.
    Returns task_id for tracking progress and live logs.
    """
    user_id = user["id"]
    access_token = user.get("access_token")
    task_id = str(uuid.uuid4())
    with _START_LOCK:
        _evict_finished_tasks()
        # 409 (not 429): the frontend retries 429 as a cold start, which could start a second search.
        if _has_active_task(user_id):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=msg(lang, "A search is already active. Please wait for it to finish.", "Вече има активно търсене. Изчакайте го да приключи."),
            )
        _update_task(
            task_id=task_id,
            status_str="pending",
            progress=0,
            log_msg=msg(lang, f"Initialized task {task_id}", f"Инициализирана задача {task_id}"),
            user_id=user_id,
            access_token=access_token,
        )
        task_snap = TASK_REGISTRY[task_id]
        initial_logs = list(task_snap["logs"])
        created_at = task_snap["created_at"]
        updated_at = task_snap["updated_at"]

    # The user JWT expires (~1h) while long searches run, so with a service role the job runs
    # without it; every write it makes is scoped by user_id.
    background_tasks.add_task(
        execute_search_job,
        task_id=task_id,
        request=request,
        user_id=user_id,
        access_token=None if os.getenv("SUPABASE_SERVICE_ROLE_KEY") else access_token,
        language=lang,
    )

    return SearchTaskStatusResponse(
        task_id=task_id,
        status="pending",
        progress=0,
        logs=initial_logs,
        jobs_found=0,
        created_at=created_at,
        updated_at=updated_at,
    )


@router.get("/status/{task_id}", response_model=SearchTaskStatusResponse, summary="Get search task status and logs")
def get_task_status(
    task_id: str,
    user: Dict[str, Any] = Depends(get_current_user_required),
):
    """
    Returns live progress, percentage, and log messages for the given task_id.
    """
    with _START_LOCK:
        t = TASK_REGISTRY.get(task_id)
        if t is not None:
            if t.get("user_id") != user["id"]:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Search task not found."
                )
            return SearchTaskStatusResponse(
                task_id=t["task_id"],
                status=t["status"],
                progress=t["progress"],
                logs=list(t["logs"]),
                jobs_found=t.get("jobs_found", 0),
                error=t.get("error"),
                created_at=t.get("created_at"),
                updated_at=t.get("updated_at"),
            )

    client = get_supabase_client()
    if client:
        try:
            if user.get("access_token"):
                client.postgrest.auth(user["access_token"])
            res = (
                client.table("scrape_tasks")
                .select("*")
                .eq("task_id", task_id)
                .eq("user_id", user["id"])
                .limit(1)
                .execute()
            )
            if res.data:
                row = res.data[0]
                return SearchTaskStatusResponse(
                    task_id=row["task_id"],
                    status=row.get("status", "unknown"),
                    progress=row.get("progress", 0),
                    logs=row.get("logs") or [],
                    jobs_found=row.get("jobs_found", 0),
                    created_at=row.get("created_at"),
                    updated_at=row.get("updated_at"),
                )
        except Exception:
            pass

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=f"Search task '{task_id}' not found."
    )


@router.get("/tasks", response_model=SearchTaskListResponse, summary="List all search tasks")
def list_tasks(
    user: Dict[str, Any] = Depends(get_current_user_required),
):
    """Lists recent in-memory search tasks for the authenticated user."""
    user_id = user["id"]
    tasks = []
    with _START_LOCK:
        for t in TASK_REGISTRY.values():
            if t.get("user_id") != user_id:
                continue
            tasks.append(
                SearchTaskStatusResponse(
                    task_id=t["task_id"],
                    status=t["status"],
                    progress=t["progress"],
                    logs=list(t["logs"][-10:]),
                    jobs_found=t.get("jobs_found", 0),
                    error=t.get("error"),
                    created_at=t.get("created_at"),
                    updated_at=t.get("updated_at"),
                )
            )
    return SearchTaskListResponse(tasks=tasks, total=len(tasks))


@router.get("/debug-jobs-bg", summary="Diagnose direct jobs.bg response from Render")
def debug_jobs_bg(
    user: Dict[str, Any] = Depends(get_current_user_required),
):
    """
    Direct HTTP diagnostic request to jobs.bg from the hosting server (Render).
    Restricted to platform administrator.
    """
    if user.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access restricted to platform administrators."
        )

    import httpx
    target_url = "https://www.jobs.bg/front_job_search.php?keywords%5B%5D=Python"
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "bg,en-US;q=0.9,en;q=0.8",
    }

    try:
        with httpx.Client(headers=headers, follow_redirects=True, timeout=15.0) as client:
            resp = client.get(target_url)
            body = resp.text
            return {
                "target_url": target_url,
                "status_code": resp.status_code,
                "headers": dict(resp.headers),
                "server_header": resp.headers.get("server"),
                "x_datadome_header": resp.headers.get("x-datadome"),
                "x_datadome_cid": resp.headers.get("x-datadome-cid"),
                "has_captcha_delivery": "captcha-delivery.com" in body or "geo.captcha-delivery.com" in body,
                "has_datadome_script": "datadome" in body.lower(),
                "body_snippet_300": body[:300],
                "body_length": len(body),
            }
    except Exception as e:
        return {
            "error": str(e),
        }

