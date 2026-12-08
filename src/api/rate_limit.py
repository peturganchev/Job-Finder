"""
In-process sliding-window rate limits (single uvicorn worker on Render).
Keyed by user id when authenticated, else by client IP. The Cloudflare Worker sets
X-Client-IP; a caller hitting Render directly can forge it, so per-IP limits are best effort.
"""
import hmac
import os
import threading
import time
from collections import defaultdict, deque
from typing import Any, Deque, Dict, Optional, Tuple

from fastapi import Depends, HTTPException, Request

from src.api.dependencies import get_current_user_optional
from src.api.i18n import msg, normalize_lang

_HITS: Dict[Tuple[str, str], Deque[float]] = defaultdict(deque)
_WINDOWS: Dict[str, int] = {}
_LOCK = threading.Lock()
_MAX_KEYS = 10_000


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    secret = os.getenv("PROXY_SECRET", "")
    provided = request.headers.get("x-proxy-secret", "")
    is_prod = bool(os.getenv("RENDER")) or os.getenv("ENVIRONMENT", "").strip().lower() == "production"
    if secret:
        trust_client_ip = hmac.compare_digest(provided.encode("utf-8"), secret.encode("utf-8"))
    else:
        trust_client_ip = not is_prod
    if trust_client_ip:
        client = request.headers.get("x-client-ip", "").strip()
        if client:
            return client
    return forwarded or (request.client.host if request.client else "unknown")


def _prune(now: float) -> None:
    for k in [k for k, v in _HITS.items() if not v or now - v[-1] > _WINDOWS[k[0]]]:
        del _HITS[k]
    if len(_HITS) > _MAX_KEYS:  # still full of fresh keys (e.g. forged IPs): drop the oldest half
        for k in sorted(_HITS, key=lambda k: _HITS[k][-1])[: len(_HITS) // 2]:
            del _HITS[k]


def rate_limit(name: str, max_calls: int, window_seconds: int):
    _WINDOWS[name] = window_seconds

    def dependency(request: Request, user: Optional[Dict[str, Any]] = Depends(get_current_user_optional)) -> None:
        key = (name, user["id"] if user else f"ip:{client_ip(request)}")
        now = time.monotonic()
        with _LOCK:
            if len(_HITS) > _MAX_KEYS:
                _prune(now)
            hits = _HITS[key]
            while hits and now - hits[0] > window_seconds:
                hits.popleft()
            if len(hits) >= max_calls:
                retry_after = int(window_seconds - (now - hits[0])) + 1
                lang = normalize_lang(request.headers.get("x-ui-language"))
                raise HTTPException(
                    status_code=429,
                    detail=msg(
                        lang,
                        "Too many requests. Please try again later.",
                        "Твърде много заявки. Опитайте отново по-късно.",
                    ),
                    # X-Rate-Limited tells the frontend not to treat this 429 as a cold start.
                    headers={"Retry-After": str(retry_after), "X-Rate-Limited": "1"},
                )
            hits.append(now)

    return dependency
