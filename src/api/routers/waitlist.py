"""
Waitlist & Access Request Router for Job-Finder v2.
Handles waitlist review, approval notifications, invite links, and registration whitelisting.
"""
import html as html_lib
import os
import smtplib
from urllib.parse import quote
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from datetime import datetime
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, EmailStr

from src.api.rate_limit import rate_limit
from src.api.dependencies import get_current_user_required, get_supabase_client, get_service_role_client, get_ui_lang
from src.api.i18n import msg

router = APIRouter()



class WaitlistActionRequest(BaseModel):
    id: str
    email: Optional[str] = None
    full_name: Optional[str] = None


class WaitlistResponse(BaseModel):
    success: bool
    message: str
    invite_url: Optional[str] = None
    email_sent: bool = False


class WhitelistCheckResponse(BaseModel):
    allowed: bool
    status: str
    message: str


def _send_approval_email(email: str, full_name: str, invite_url: str) -> bool:
    """
    Attempts to send an approval email using available infrastructure:
    1. Native Supabase Auth Admin invite (zero external email setup needed)
    2. Resend REST API (if RESEND_API_KEY is configured)
    3. Custom SMTP (if configured)
    """
    # full_name/email come from anonymous waitlist submissions: escape before embedding in HTML.
    safe_name = html_lib.escape(full_name or "Колега")
    safe_url = html_lib.escape(invite_url, quote=True)
    # 1. Supabase Auth Native Invite
    srv_client = get_service_role_client()
    if srv_client and hasattr(srv_client, "auth") and hasattr(srv_client.auth, "admin"):
        try:
            invite_res = srv_client.auth.admin.invite_user_by_email(
                email,
                options={
                    "data": {"full_name": full_name or ""},
                    "redirect_to": invite_url
                }
            )
            if invite_res and getattr(invite_res, "user", None):
                print(f"✅ Supabase Auth изпрати покана за регистрация до {email}")
                return True
        except Exception as e:
            err_msg = str(e).lower()
            print(f"⚠️ Supabase invite_user_by_email info: {e}")
            if "already" in err_msg or "exists" in err_msg:
                # User already exists in auth.users
                return True

    # 2. Resend REST API (if configured)
    resend_key = os.getenv("RESEND_API_KEY")
    if resend_key:
        try:
            import httpx
            sender = os.getenv("RESEND_FROM") or os.getenv("EMAIL_FROM") or "Job-Finder AI <onboarding@resend.dev>"
            html = f"""
            <html>
              <body style="font-family: Arial, sans-serif; background-color: #090d16; color: #f1f5f9; padding: 24px;">
                <div style="max-width: 540px; margin: 0 auto; background-color: #0f172a; border: 1px solid #1e293b; border-radius: 16px; padding: 32px; text-align: center;">
                  <h2 style="color: #10b981; margin-bottom: 12px;">Поздравления, {safe_name}!</h2>
                  <p style="color: #cbd5e1; font-size: 15px; line-height: 1.6;">
                    Вашата заявка за ранен достъп до <strong>Job-Finder v2</strong> беше одобрена.
                  </p>
                  <p style="color: #94a3b8; font-size: 13px; line-height: 1.5; margin-bottom: 24px;">
                    Кликнете на бутона по-долу, за да създадете своята парола и да активирате профила си.
                  </p>
                  <a href="{safe_url}" style="display: inline-block; background: linear-gradient(135deg, #10b981, #14b8a6); color: #022c22; font-weight: bold; text-decoration: none; padding: 12px 28px; border-radius: 10px; font-size: 14px;">
                    Завърши регистрацията →
                  </a>
                  <p style="color: #64748b; font-size: 11px; margin-top: 24px;">
                    Или отворете директно следния линк в браузъра:<br>
                    <a href="{safe_url}" style="color: #38bdf8;">{safe_url}</a>
                  </p>
                </div>
              </body>
            </html>
            """
            resp = httpx.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {resend_key}", "Content-Type": "application/json"},
                json={
                    "from": sender,
                    "to": [email],
                    "subject": "🎉 Вашият достъп до Job-Finder v2 е одобрен!",
                    "html": html,
                },
                timeout=10.0,
            )
            if resp.status_code in [200, 201]:
                print(f"✅ Resend изпрати покана до {email}")
                return True
            else:
                print(f"⚠️ Resend status: {resp.status_code} {resp.text}")
        except Exception as e:
            print(f"⚠️ Resend грешка: {e}")

    # 3. Custom SMTP fallback
    smtp_host = os.getenv("SMTP_HOST")
    smtp_port = int(os.getenv("SMTP_PORT", 587))
    smtp_user = os.getenv("SMTP_USER")
    smtp_password = os.getenv("SMTP_PASSWORD")
    sender = os.getenv("SMTP_FROM") or smtp_user or "no-reply@archevyn.dev"

    if smtp_host and smtp_user and smtp_password:
        try:
            msg = MIMEMultipart("alternative")
            msg["Subject"] = "🎉 Вашият достъп до Job-Finder v2 е одобрен!"
            msg["From"] = f"Job-Finder AI <{sender}>"
            msg["To"] = email

            html = f"""
            <html>
              <body style="font-family: Arial, sans-serif; background-color: #090d16; color: #f1f5f9; padding: 24px;">
                <div style="max-width: 540px; margin: 0 auto; background-color: #0f172a; border: 1px solid #1e293b; border-radius: 16px; padding: 32px; text-align: center;">
                  <h2 style="color: #10b981; margin-bottom: 12px;">Поздравления, {safe_name}!</h2>
                  <p style="color: #cbd5e1; font-size: 15px; line-height: 1.6;">
                    Вашата заявка за ранен достъп до <strong>Job-Finder v2</strong> беше одобрена.
                  </p>
                  <p style="color: #94a3b8; font-size: 13px; line-height: 1.5; margin-bottom: 24px;">
                    Кликнете на бутона по-долу, за да създадете своята парола и да активирате профила си.
                  </p>
                  <a href="{safe_url}" style="display: inline-block; background: linear-gradient(135deg, #10b981, #14b8a6); color: #022c22; font-weight: bold; text-decoration: none; padding: 12px 28px; border-radius: 10px; font-size: 14px;">
                    Завърши регистрацията →
                  </a>
                  <p style="color: #64748b; font-size: 11px; margin-top: 24px;">
                    Или отворете директно следния линк в браузъра:<br>
                    <a href="{safe_url}" style="color: #38bdf8;">{safe_url}</a>
                  </p>
                </div>
              </body>
            </html>
            """
            msg.attach(MIMEText(html, "html"))

            with smtplib.SMTP(smtp_host, smtp_port, timeout=10) as server:
                server.starttls()
                server.login(smtp_user, smtp_password)
                server.send_message(msg)
            return True
        except Exception as e:
            print(f"⚠️ Грешка при изпращане по SMTP: {e}")
            return False

    return False


@router.get("/requests", summary="List all waitlist requests (Admin only)")
def list_waitlist_requests(
    user: Dict[str, Any] = Depends(get_current_user_required),
):
    """Returns all access requests. Restricted to administrators."""
    client = get_supabase_client()
    srv_client = get_service_role_client()
    db = srv_client or client
    if not db:
        raise HTTPException(status_code=500, detail="Database not configured")

    if user.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access restricted to platform administrators."
        )

    try:
        res = db.table("access_requests").select("*").order("created_at", desc=True).execute()
        return res.data or []
    except Exception as e:
        print(f"⚠️ Waitlist read failed: {e}")
        raise HTTPException(status_code=500, detail="Error reading requests.")


@router.post("/approve", response_model=WaitlistResponse, summary="Approve waitlist candidate")
def approve_request(
    payload: WaitlistActionRequest,
    user: Dict[str, Any] = Depends(get_current_user_required),
    lang: str = Depends(get_ui_lang),
):
    """
    Approves candidate, updates DB status, generates invitation link,
    and optionally sends an email if SMTP is configured.
    """
    client = get_supabase_client()
    srv_client = get_service_role_client()
    db = srv_client or client
    if not db:
        raise HTTPException(status_code=500, detail="Database not configured")

    if user.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access restricted to platform administrators."
        )

    # 1. Update status to approved; the invite goes only to the email stored on that row.
    try:
        update_res = db.table("access_requests").update({
            "status": "approved"
        }).eq("id", payload.id).execute()
    except Exception as e:
        print(f"⚠️ Waitlist approve failed: {e}")
        raise HTTPException(status_code=500, detail="Database update failed.")

    row = (update_res.data or [None])[0]
    target_email = (row or {}).get("email")
    target_name = (row or {}).get("full_name") or ""
    if not target_email:
        raise HTTPException(status_code=404, detail="Request not found or has no email")

    # 2. Build invite URL (using query param to guarantee reliable routing across all browsers)
    invite_url = f"https://job-finder.archevyn.dev/?register=true&email={quote(target_email)}"

    # 3. Send email if possible
    email_sent = _send_approval_email(target_email, target_name, invite_url)

    return WaitlistResponse(
        success=True,
        message=msg(
            lang,
            f"Candidate {target_email} was approved successfully." + (" Email sent." if email_sent else " Copy the invite link."),
            f"Кандидатът {target_email} беше успешно одобрен." + (" Имейлът е изпратен." if email_sent else " Копирайте линка с поканата."),
        ),
        invite_url=invite_url,
        email_sent=email_sent
    )


@router.post("/reject", response_model=WaitlistResponse, summary="Reject waitlist candidate")
def reject_request(
    payload: WaitlistActionRequest,
    user: Dict[str, Any] = Depends(get_current_user_required),
    lang: str = Depends(get_ui_lang),
):
    """Rejects waitlist applicant."""
    client = get_supabase_client()
    srv_client = get_service_role_client()
    db = srv_client or client
    if not db:
        raise HTTPException(status_code=500, detail="Database not configured")

    if user.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access restricted to platform administrators."
        )

    try:
        db.table("access_requests").update({
            "status": "rejected"
        }).eq("id", payload.id).execute()
        return WaitlistResponse(
            success=True,
            message=msg(lang, "Request was rejected.", "Заявката беше отказана."),
            invite_url=None,
            email_sent=False
        )
    except Exception as e:
        print(f"⚠️ Waitlist reject failed: {e}")
        raise HTTPException(status_code=500, detail="Database update failed.")


@router.get(
    "/check/{email}",
    response_model=WhitelistCheckResponse,
    summary="Check if email is whitelisted for signup",
    dependencies=[Depends(rate_limit("waitlist_check", 10, 600))],
)
def check_whitelist(email: str, lang: str = Depends(get_ui_lang)):
    """
    Public check before registration to verify that the user was approved in the waitlist.
    """
    clean_email = email.strip().lower()

    db = get_service_role_client() or get_supabase_client()
    if not db:
        return WhitelistCheckResponse(
            allowed=False,
            status="error",
            message=msg(
                lang,
                "Access verification service is temporarily unavailable.",
                "Услугата за проверка на достъп е временно недостъпна.",
            ),
        )

    try:
        res = db.table("access_requests").select("status").eq("email", clean_email).execute()
        if not res.data:
            return WhitelistCheckResponse(
                allowed=False,
                status="not_found",
                message=msg(
                    lang,
                    "This email was not found on the waitlist. Please request access first.",
                    "Този имейл не е намерен в списъка с чакащи. Моля, първо заявете достъп.",
                ),
            )

        statuses = {r.get("status") for r in res.data}
        # Duplicate requests: any approved row wins, then pending.
        st = "approved" if "approved" in statuses else "pending" if "pending" in statuses else res.data[0].get("status")
        if st == "approved":
            return WhitelistCheckResponse(
                allowed=True,
                status="approved",
                message=msg(lang, "Your access is approved!", "Вашият достъп е одобрен!"),
            )
        elif st == "rejected":
            return WhitelistCheckResponse(
                allowed=False,
                status="rejected",
                message=msg(
                    lang,
                    "The access request for this email was rejected by the administrator.",
                    "Заявката за този имейл е отказана от администратора.",
                ),
            )
        else:
            return WhitelistCheckResponse(
                allowed=False,
                status="pending",
                message=msg(
                    lang,
                    "Your request is still under review by the team. You will be notified once approved.",
                    "Вашата заявка все още се преглежда от екипа. Ще получите известие, когато бъдете одобрен.",
                ),
            )
    except Exception as e:
        print(f"⚠️ Грешка при проверка на whitelist: {e}")
        return WhitelistCheckResponse(
            allowed=False,
            status="error",
            message=msg(
                lang,
                "Access verification service is temporarily unavailable.",
                "Услугата за проверка на достъп е временно недостъпна.",
            ),
        )
