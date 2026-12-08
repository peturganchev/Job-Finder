"""
CV intelligence and Cover Letter generation router for Job-Finder v2.
Handles PDF uploading, text extraction, structured profile parsing, and cover letter generation.
"""
import io
import re
from typing import Optional, Dict, Any, List
from fastapi import APIRouter, UploadFile, File, Form, Depends, HTTPException, status
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel

from src.api.rate_limit import rate_limit
from src.api.schemas import (
    CVParseResponse,
    CVTextParseRequest,
    CoverLetterRequest,
    CoverLetterResponse,
    KeywordSuggestRequest,
    KeywordSuggestResponse,
)
from src.api.dependencies import get_repo, get_analyzer, get_current_user_required, get_ui_lang
from src.api.i18n import msg
from src.intelligence.cv_parser import CVAIExtractor
from src.intelligence.keyword_advisor import suggest_keywords

router = APIRouter()


MAX_CV_BYTES = 5 * 1024 * 1024
MAX_CV_PAGES = 20
MAX_CV_TEXT_CHARS = 50_000


def _extract_text_from_pdf_bytes(pdf_bytes: bytes, lang: str = "en") -> str:
    """Extracts text from a size- and page-capped PDF using pypdf."""
    import pypdf

    if not pdf_bytes.startswith(b"%PDF"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=msg(lang, "File is not a valid PDF.", "Файлът не е валиден PDF."),
        )
    try:
        reader = pypdf.PdfReader(io.BytesIO(pdf_bytes))
        if len(reader.pages) > MAX_CV_PAGES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=msg(
                    lang,
                    f"PDF file is too long (over {MAX_CV_PAGES} pages).",
                    f"PDF файлът е твърде дълъг (над {MAX_CV_PAGES} страници).",
                ),
            )
        extracted_text = [t for page in reader.pages if (t := page.extract_text())]
    except HTTPException:
        raise
    except Exception as e:
        print(f"⚠️ PDF parse error: {e}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=msg(lang, "PDF file could not be read.", "PDF файлът не може да бъде прочетен."),
        )
    return "\n".join(extracted_text).strip()[:MAX_CV_TEXT_CHARS]


def _heuristic_cv_extract(text: str) -> Dict[str, Any]:
    """Fallback extraction when Gemini key is not configured."""
    lower = text.lower()
    skills_catalog = [
        "python", "langchain", "llamaindex", "crewai", "autogen", "rag",
        "fastapi", "docker", "kubernetes", "aws", "azure", "gcp",
        "pytorch", "tensorflow", "sql", "postgresql", "react", "typescript",
        "git", "linux", "prompt engineering", "openai", "gemini"
    ]
    detected_skills = [s.title() for s in skills_catalog if re.search(r"\b" + re.escape(s) + r"\b", lower)]

    # Years of experience heuristic
    years = 2
    y_match = re.search(r"(\d+)\+?\s*(?:years?|години)\b", lower)
    if y_match:
        try:
            years = int(y_match.group(1))
        except ValueError:
            pass

    # Guess name from first non-empty line
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    guessed_name = lines[0] if lines and len(lines[0]) < 40 else "AI Engineer Candidate"

    return {
        "name": guessed_name,
        "current_title": "Software Engineer / AI Enthusiast",
        "summary": "Experienced software practitioner focusing on Agentic AI workflows, LLM applications, and modern backend architectures.",
        "current_skills": detected_skills or ["Python", "FastAPI", "Prompt Engineering"],
        "experience_years": years,
        "target_roles": ["Agentic AI Engineer", "LLM Systems Engineer", "Python Backend Developer"],
        "languages": ["English", "Bulgarian"],
    }


@router.post("/parse", response_model=CVParseResponse, summary="Parse CV from PDF file or text", dependencies=[Depends(rate_limit("cv_parse", 10, 3600))])
async def parse_cv(
    file: Optional[UploadFile] = File(None, description="Uploaded CV in PDF format"),
    text: Optional[str] = Form(None, description="Optional raw text input"),
    user: Dict[str, Any] = Depends(get_current_user_required),
    analyzer = Depends(get_analyzer),
    lang: str = Depends(get_ui_lang),
):
    """
    Parses candidate CV. Accepts either a PDF upload or raw text.
    Extracts candidate profile, skills, experience, and target roles using Gemini AI.
    """
    raw_text = ""
    if file:
        content = await file.read(MAX_CV_BYTES + 1)
        if len(content) > MAX_CV_BYTES:
            raise HTTPException(
                status_code=413,
                detail=msg(lang, "File is larger than 5 MB.", "Файлът е по-голям от 5 MB."),
            )
        if not content:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Uploaded file is empty."
            )
        raw_text = _extract_text_from_pdf_bytes(content, lang=lang)
    elif text:
        raw_text = text.strip()[:MAX_CV_TEXT_CHARS]

    if not raw_text:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No content provided. Please upload a PDF file or provide CV text."
        )

    api_key = analyzer.api_key
    parsed_data = {}

    if api_key:
        try:
            extractor = CVAIExtractor(api_key=api_key, model_name=analyzer.model_name)
            parsed_data = await run_in_threadpool(extractor.parse_cv, raw_text, lang)
        except Exception as e:
            print(f"⚠️ Gemini CV extraction failed, using heuristic: {e}")

    if not parsed_data:
        parsed_data = _heuristic_cv_extract(raw_text)

    return CVParseResponse(
        name=parsed_data.get("name"),
        current_title=parsed_data.get("current_title"),
        summary=parsed_data.get("summary"),
        current_skills=parsed_data.get("current_skills") or [],
        experience_years=parsed_data.get("experience_years") or 0,
        target_roles=parsed_data.get("target_roles") or [],
        languages=parsed_data.get("languages") or [],
        raw_text=raw_text[:2000],
        success=True
    )


@router.post("/parse-text", response_model=CVParseResponse, summary="Parse CV from JSON text body", dependencies=[Depends(rate_limit("cv_parse", 10, 3600))])
def parse_cv_json(
    body: CVTextParseRequest,
    user: Dict[str, Any] = Depends(get_current_user_required),
    analyzer = Depends(get_analyzer),
    lang: str = Depends(get_ui_lang),
):
    """Alternative JSON body endpoint for parsing CV plain text."""
    raw_text = body.text.strip()
    if not raw_text:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="CV text cannot be empty."
        )

    api_key = analyzer.api_key
    parsed_data = {}

    if api_key:
        try:
            extractor = CVAIExtractor(api_key=api_key, model_name=analyzer.model_name)
            parsed_data = extractor.parse_cv(raw_text, lang)
        except Exception as e:
            print(f"⚠️ Gemini CV extraction failed, using heuristic: {e}")

    if not parsed_data:
        parsed_data = _heuristic_cv_extract(raw_text)

    return CVParseResponse(
        name=parsed_data.get("name"),
        current_title=parsed_data.get("current_title"),
        summary=parsed_data.get("summary"),
        current_skills=parsed_data.get("current_skills") or [],
        experience_years=parsed_data.get("experience_years") or 0,
        target_roles=parsed_data.get("target_roles") or [],
        languages=parsed_data.get("languages") or [],
        raw_text=raw_text[:2000],
        success=True
    )


@router.post("/cover-letter", response_model=CoverLetterResponse, summary="Generate customized cover letter", dependencies=[Depends(rate_limit("cover_letter", 30, 3600))])
def generate_cover_letter(
    payload: CoverLetterRequest,
    repo = Depends(get_repo),
    analyzer = Depends(get_analyzer),
    lang: str = Depends(get_ui_lang),
):
    """
    Generates tailored cover letter using Google Gemini AI.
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
            detail="Job title and company name are required."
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


@router.post("/suggest-keywords", response_model=KeywordSuggestResponse, summary="AI-suggested search keywords", dependencies=[Depends(rate_limit("keyword_helper", 60, 3600))])
def suggest_search_keywords(
    payload: KeywordSuggestRequest,
    analyzer = Depends(get_analyzer),
    lang: str = Depends(get_ui_lang),
):
    if analyzer is None or not analyzer.is_configured():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=msg(
                lang,
                "Add a Gemini API key in Settings to use AI help.",
                "Добави Gemini ключ в Настройки, за да ползваш помощта от AI.",
            ),
        )
    profile = analyzer.profile or None
    answers = {k: v.strip() if isinstance(v, str) else v for k, v in payload.model_dump().items() if v}
    if not any(answers.get(k) for k in ("current_role", "goal", "likes")) and not profile:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=msg(
                lang,
                "Fill in at least one question or upload a CV in Profile.",
                "Попълни поне един въпрос или качи CV в Профил.",
            ),
        )
    try:
        result = suggest_keywords(analyzer, answers, profile, lang)
    except Exception as e:
        print(f"⚠️ suggest-keywords error: {e}")
        result = {}
    if not result.get("keywords"):
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=msg(
                lang,
                "AI could not suggest keywords. Please try again.",
                "AI не успя да предложи ключови думи. Опитай пак.",
            ),
        )
    return KeywordSuggestResponse(**result)
