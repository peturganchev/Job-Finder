"""
Settings router for Job-Finder v2.
Manages user settings, Gemini API key validation, model selection, blacklists, and roadmap progress.
"""
import hashlib
import os
import time
from typing import Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException, status

from src.api.rate_limit import rate_limit
from src.api.schemas import (
    SettingsResponse,
    SettingsUpdateRequest,
    GeminiVerifyRequest,
    GeminiVerifyResponse,
    StandardMessageResponse,
)
from src.api.dependencies import (
    get_current_user_required,
    get_ui_lang,
    get_user_settings_client,
)
from src.api.i18n import msg
from src.intelligence.gemini_analyzer import get_available_gemini_models

router = APIRouter()

# Model lists per key, so GET /api/settings doesn't call Google on every request.
_MODELS_TTL_SECONDS = 3600
_models_cache: Dict[str, Any] = {}


def _cached_models(api_key: Optional[str]):
    if not api_key:
        return get_available_gemini_models(None)
    digest = hashlib.sha256(api_key.encode()).hexdigest()
    hit = _models_cache.get(digest)
    if hit and time.monotonic() - hit[0] < _MODELS_TTL_SECONDS:
        return hit[1]
    models = get_available_gemini_models(api_key)
    if models != get_available_gemini_models(None):  # don't pin the fallback list after a Google error
        if len(_models_cache) > 1000:
            _models_cache.clear()
        _models_cache[digest] = (time.monotonic(), models)
    return models


def _mask_key(key: Optional[str]) -> Optional[str]:
    if not key:
        return None
    if len(key) <= 8:
        return "***"
    return f"{key[:6]}...{key[-4:]}"


DEFAULT_ACTIVE_SOURCES = ["dev_bg", "jobs_bg", "linkedin", "euremotejobs", "hackernews", "himalayas", "remoteok", "weworkremotely"]


@router.get("", response_model=SettingsResponse, summary="Get current application and user settings")
def get_settings(user: Dict[str, Any] = Depends(get_current_user_required)):
    user_id = user["id"]
    client = get_user_settings_client(user.get("access_token"))

    db_settings = {}
    if client:
        try:
            res = client.table("user_settings").select("*").eq("user_id", str(user_id)).limit(1).execute()
            if res.data:
                db_settings = res.data[0]
        except Exception as e:
            print(f"⚠️ Error loading Supabase user_settings: {e}")

    raw_api_key = db_settings.get("gemini_api_key")
    from src.intelligence.gemini_analyzer import normalize_model_name
    gemini_model = normalize_model_name(db_settings.get("gemini_model"))
    available_models = _cached_models(raw_api_key)

    blacklist_title = db_settings.get("blacklist_titles") or []
    blacklist_companies = db_settings.get("blacklist_companies") or []
    search_keywords = db_settings.get("keywords") if (db_settings and "keywords" in db_settings and db_settings["keywords"] is not None) else []

    db_sources = db_settings.get("sources") if (db_settings and "sources" in db_settings) else None
    if db_sources:
        if isinstance(db_sources, dict):
            active_sources = [k for k, v in db_sources.items() if v]
        elif isinstance(db_sources, list):
            active_sources = db_sources
        else:
            active_sources = list(DEFAULT_ACTIVE_SOURCES)
    else:
        active_sources = list(DEFAULT_ACTIVE_SOURCES)

    normalized_sources = []
    for s in active_sources:
        norm = str(s).strip().replace(".", "_")
        if norm and norm not in normalized_sources:
            normalized_sources.append(norm)

    roadmap_progress = db_settings.get("roadmap_progress") or {}
    ui_prefs = roadmap_progress.get("_ui_preferences", {}) if isinstance(roadmap_progress, dict) else {}

    ui_mode = db_settings.get("ui_mode") or ui_prefs.get("ui_mode") or "simple"
    theme = db_settings.get("theme") or ui_prefs.get("theme") or "dark"
    max_jobs = db_settings.get("max_jobs_per_source") or ui_prefs.get("max_jobs_per_source") or 25
    location = db_settings.get("location") or "Bulgaria"
    remote_location = db_settings.get("remote_location") or "Europe"

    return SettingsResponse(
        gemini_api_key_masked=_mask_key(raw_api_key),
        gemini_model=gemini_model,
        available_models=available_models,
        blacklist_title=blacklist_title,
        blacklist_companies=blacklist_companies,
        search_keywords=search_keywords,
        active_sources=normalized_sources,
        max_jobs_per_source=max_jobs,
        location=location,
        remote_location=remote_location,
        roadmap_progress=roadmap_progress,
        ui_mode=ui_mode,
        theme=theme,
    )


@router.post("", response_model=StandardMessageResponse, summary="Update user and application settings")
def update_settings(
    req: SettingsUpdateRequest,
    user: Dict[str, Any] = Depends(get_current_user_required),
    lang: str = Depends(get_ui_lang),
):
    user_id = user["id"]
    client = get_user_settings_client(user.get("access_token"))
    saved = False
    if client:
        try:
            update_payload: Dict[str, Any] = {
                "user_id": str(user_id),
            }
            if req.gemini_api_key is not None:
                update_payload["gemini_api_key"] = req.gemini_api_key.strip() or None
            if req.gemini_model is not None:
                update_payload["gemini_model"] = req.gemini_model.strip()
            if req.blacklist_title is not None:
                update_payload["blacklist_titles"] = [t.strip() for t in req.blacklist_title if t.strip()]
            if req.blacklist_companies is not None:
                update_payload["blacklist_companies"] = [c.strip() for c in req.blacklist_companies if c.strip()]
            if req.search_keywords is not None:
                update_payload["keywords"] = [k.strip() for k in req.search_keywords if k.strip()]
            if req.location is not None:
                update_payload["location"] = req.location.strip()
            if req.remote_location is not None:
                update_payload["remote_location"] = req.remote_location.strip()
            if req.roadmap_progress is not None:
                update_payload["roadmap_progress"] = req.roadmap_progress
            if req.ui_mode is not None:
                update_payload["ui_mode"] = req.ui_mode
            if req.theme is not None:
                update_payload["theme"] = req.theme
            if req.max_jobs_per_source is not None:
                update_payload["max_jobs_per_source"] = req.max_jobs_per_source
            if req.active_sources is not None:
                update_payload["sources"] = {
                    src: (src in req.active_sources or src.replace("_", ".") in req.active_sources)
                    for src in DEFAULT_ACTIVE_SOURCES
                }

            try:
                client.table("user_settings").upsert(update_payload, on_conflict="user_id").execute()
                saved = True
            except Exception as upsert_err:
                err_str = str(upsert_err).lower()
                print(f"⚠️ Primary user_settings upsert error: {err_str}")

                fallback_payload = dict(update_payload)
                cur_rp = fallback_payload.get("roadmap_progress")
                can_fallback = True
                if not isinstance(cur_rp, dict):
                    try:
                        existing = client.table("user_settings").select("roadmap_progress").eq("user_id", str(user_id)).limit(1).execute()
                        if existing.data and isinstance(existing.data[0].get("roadmap_progress"), dict):
                            cur_rp = existing.data[0]["roadmap_progress"]
                        else:
                            cur_rp = {}
                    except Exception as select_err:
                        print(f"⚠️ Could not load existing roadmap_progress; skipping fallback upsert: {select_err}")
                        can_fallback = False

                if can_fallback:
                    cur_ui = cur_rp.get("_ui_preferences", {}) if isinstance(cur_rp.get("_ui_preferences"), dict) else {}
                    if req.ui_mode is not None:
                        cur_ui["ui_mode"] = req.ui_mode
                    elif "ui_mode" not in cur_ui:
                        cur_ui["ui_mode"] = "simple"

                    if req.theme is not None:
                        cur_ui["theme"] = req.theme
                    elif "theme" not in cur_ui:
                        cur_ui["theme"] = "dark"

                    if req.max_jobs_per_source is not None:
                        cur_ui["max_jobs_per_source"] = req.max_jobs_per_source
                    elif "max_jobs_per_source" not in cur_ui:
                        cur_ui["max_jobs_per_source"] = 25

                    cur_rp["_ui_preferences"] = cur_ui
                    fallback_payload["roadmap_progress"] = cur_rp
                    for k in ["ui_mode", "theme", "max_jobs_per_source", "location", "remote_location"]:
                        fallback_payload.pop(k, None)

                    try:
                        client.table("user_settings").upsert(fallback_payload, on_conflict="user_id").execute()
                        saved = True
                        print("✅ Resilient user_settings upsert succeeded with embedded _ui_preferences.")
                    except Exception as final_err:
                        print(f"⚠️ Resilient user_settings upsert failed: {final_err}")
        except Exception as e:
            print(f"⚠️ Error updating Supabase user_settings: {e}")

    if not saved:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=msg(
                lang,
                "Settings could not be saved. Please try again.",
                "Настройките не бяха запазени. Опитайте отново.",
            ),
        )

    return StandardMessageResponse(
        success=True,
        message=msg(lang, "Settings updated successfully!", "Настройките бяха обновени успешно!"),
    )


@router.post("/verify-gemini", response_model=GeminiVerifyResponse, summary="Verify Google Gemini API Key", dependencies=[Depends(rate_limit("verify_gemini", 10, 600))])
def verify_gemini_key(
    req: GeminiVerifyRequest,
    user: Dict[str, Any] = Depends(get_current_user_required),
    lang: str = Depends(get_ui_lang),
):
    key = req.api_key.strip()
    if not key:
        # No key typed: use the saved one (the browser can't read it since migration 007).
        client = get_user_settings_client(user.get("access_token"))
        try:
            res = client.table("user_settings").select("gemini_api_key").eq("user_id", str(user["id"])).limit(1).execute() if client else None
            key = ((res.data or [{}])[0].get("gemini_api_key") or "").strip() if res else ""
        except Exception as e:
            print(f"⚠️ Could not load saved Gemini key: {e}")
    if not key:
        return GeminiVerifyResponse(
            valid=False,
            models=[],
            message=msg(lang, "Please enter an API key.", "Моля, въведете API ключ."),
        )

    try:
        from google import genai
        from google.genai import types
        from src.intelligence.gemini_analyzer import PREFERRED_GEMINI_MODELS
        client = genai.Client(api_key=key, http_options=types.HttpOptions(timeout=15_000))
        extracted = []
        # Calling models.list() triggers network auth check
        for m in client.models.list():
            name = getattr(m, "name", "").replace("models/", "").strip()
            lower = name.lower()
            if (
                any(k in lower for k in ["flash", "pro", "antigravity"])
                and not any(k in lower for k in ["2.5", "tts", "image", "embedding", "live", "transcribe", "robotics"])
            ):
                extracted.append(name)

        if not extracted:
            extracted = list(PREFERRED_GEMINI_MODELS)

        final_list = [p for p in PREFERRED_GEMINI_MODELS if p in extracted]
        for m in sorted(extracted):
            if m not in final_list:
                final_list.append(m)

        return GeminiVerifyResponse(
            valid=True,
            models=final_list,
            message=msg(
                lang,
                f"Verification successful! {len(final_list)} Gemini models available.",
                f"Успешна верификация! Достъпни са {len(final_list)} Gemini модела.",
            ),
        )
    except Exception as e:
        print(f"⚠️ Gemini key verification failed: {e}")
        err_msg = msg(
            lang,
            "The key could not be verified. Please try again later.",
            "Ключът не можа да бъде проверен. Опитайте отново по-късно.",
        )
        if "API_KEY_INVALID" in str(e) or "400" in str(e):
            err_msg = msg(
                lang,
                "Invalid Google Gemini API key. Please check your key in Google AI Studio.",
                "Невалиден Google Gemini API ключ. Моля, проверете ключа в Google AI Studio.",
            )
        return GeminiVerifyResponse(
            valid=False,
            models=[],
            message=msg(lang, f"Error: {err_msg}", f"Грешка: {err_msg}"),
        )

