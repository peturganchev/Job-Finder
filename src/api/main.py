"""
Job-Finder v2 FastAPI Main Application.
Provides REST API endpoints for the React frontend, background scrapers, and Gemini AI intelligence.
"""
import os
from datetime import datetime
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from starlette.responses import JSONResponse

from src.api.i18n import lang_from_scope, msg
from src.api.schemas import HealthResponse
from src.api.routers import jobs, search, cv, market, settings, waitlist

# Largest body any endpoint accepts: the 5 MB CV PDF plus multipart overhead.
MAX_REQUEST_BYTES = 6 * 1024 * 1024

# Render sets RENDER=true; production hides the API docs and drops localhost CORS origins.
IS_PRODUCTION = bool(os.getenv("RENDER")) or os.getenv("ENVIRONMENT", "").strip().lower() == "production"

app = FastAPI(
    title="Job-Finder Market Intelligence API",
    description="Autonomous AI/ML job search, matching, and intelligence platform for Bulgaria & Remote",
    version="2.0.0",
    docs_url=None if IS_PRODUCTION else "/docs",
    redoc_url=None if IS_PRODUCTION else "/redoc",
    openapi_url=None if IS_PRODUCTION else "/openapi.json",
)

# CORS Configuration for React Frontend
origins = ["https://job-finder.archevyn.dev"]
if not IS_PRODUCTION:
    origins += [
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
    ]
frontend_origin = os.getenv("FRONTEND_ORIGIN")
if frontend_origin:
    origins.append(frontend_origin.strip())


class BodySizeLimitMiddleware:
    """Rejects bodies over MAX_REQUEST_BYTES before they are buffered, chunked ones included.
    Added before CORS (and not via FastAPI(max_body_size=...)) so the 413 carries CORS headers."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        lang = lang_from_scope(scope)
        too_large = msg(lang, "Request body is too large.", "Заявката е твърде голяма.")
        length = dict(scope["headers"]).get(b"content-length")
        if length and (not length.isdigit() or int(length) > MAX_REQUEST_BYTES):
            return await JSONResponse({"detail": too_large}, status_code=413)(scope, receive, send)

        received = 0

        async def limited_receive():
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > MAX_REQUEST_BYTES:
                    # FastAPI re-raises HTTPException from body parsing; other errors become 400.
                    raise HTTPException(status_code=413, detail=too_large)
            return message

        await self.app(scope, limited_receive, send)


class SecurityHeadersMiddleware:
    """Adds baseline security headers to all HTTP responses."""

    _DEFAULT_HEADERS = (
        (b"x-content-type-options", b"nosniff"),
        (b"x-frame-options", b"DENY"),
        (b"referrer-policy", b"strict-origin-when-cross-origin"),
        (b"cache-control", b"no-store"),
    )

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                existing = {k.lower() for k, _ in headers}
                for key, val in self._DEFAULT_HEADERS:
                    if key not in existing:
                        headers.append((key, val))
                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, send_with_headers)


app.add_middleware(BodySizeLimitMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Rate-Limited", "Retry-After"],
)
app.add_middleware(SecurityHeadersMiddleware)


@app.get("/", summary="Root index")
def root_index():
    return {
        "name": "Job-Finder Market Intelligence API",
        "version": "2.0.0",
        "docs": None if IS_PRODUCTION else "/docs",
        "status": "active",
        "timestamp": datetime.now().isoformat()
    }


@app.get("/api/health", response_model=HealthResponse, summary="Service health check")
def health_check():
    """Returns server and database status."""
    is_supabase = bool(os.getenv("SUPABASE_URL") and (os.getenv("SUPABASE_SERVICE_ROLE_KEY") or os.getenv("SUPABASE_KEY")))
    return HealthResponse(
        status="healthy",
        version="2.0.0",
        timestamp=datetime.now().isoformat(),
        database="Supabase (PostgreSQL)" if is_supabase else "SQLite (Local fallback)",
    )


# Include modular route handlers
app.include_router(jobs.router, prefix="/api/jobs", tags=["Jobs"])
app.include_router(search.router, prefix="/api/search", tags=["Search & Scraping"])
app.include_router(cv.router, prefix="/api/cv", tags=["CV & Applications"])
app.include_router(market.router, prefix="/api/market", tags=["Market Intelligence"])
app.include_router(settings.router, prefix="/api/settings", tags=["Settings"])
app.include_router(waitlist.router, prefix="/api/waitlist", tags=["Waitlist"])



if __name__ == "__main__":
    import uvicorn
    uvicorn.run("src.api.main:app", host="0.0.0.0", port=8000, reload=True)
