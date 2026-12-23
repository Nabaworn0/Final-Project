"""KMUTNB SSO (OAuth 2.0 / OpenID Connect, https://sso.kmutnb.ac.th/site/api-document).

Authorization Code flow: the browser goes to /auth/authorize, comes back to our callback with a
one-use code, and the server trades the code for an access token (client id + secret in a Basic
header), then reads the user from /resources/userinfo. Standard library only, like services/llm.py.
"""

import base64
import hashlib
import json
import secrets
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass

from ..config import settings

TIMEOUT_S = 20  # student_info comes from REG in real time and may take up to 10 s


class SsoError(Exception):
    """The SSO server refused or could not be reached."""


def enabled() -> bool:
    return bool(settings.sso_client_id and settings.sso_client_secret and settings.sso_redirect_uri)


def new_verifier() -> str:
    """PKCE code_verifier (RFC 7636): 43-128 characters."""
    return secrets.token_urlsafe(48)


def challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def authorize_url(state: str, verifier: str) -> str:
    params = {
        "response_type": "code",
        "client_id": settings.sso_client_id,
        "redirect_uri": settings.sso_redirect_uri,
        "scope": settings.sso_scope,
        "state": state,
    }
    if settings.sso_pkce:
        params |= {"code_challenge": challenge(verifier), "code_challenge_method": "S256"}
    return f"{settings.sso_base_url}/auth/authorize?{urllib.parse.urlencode(params, quote_via=urllib.parse.quote)}"


def _basic_auth() -> str:
    pair = f"{settings.sso_client_id}:{settings.sso_client_secret}".encode()
    return "Basic " + base64.b64encode(pair).decode()


def _call(request: urllib.request.Request) -> dict:
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_S) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as exc:
        try:
            body = json.loads(exc.read())
            detail = f"{body.get('error')}: {body.get('error_description', '')}"
        except Exception:  # noqa: BLE001 - any unreadable error body
            detail = str(exc)
        raise SsoError(f"HTTP {exc.code} {detail}") from exc
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        raise SsoError(str(exc)) from exc


def exchange_code(code: str, verifier: str) -> dict:
    """POST /auth/token: the authorization code for an access token (plus user_info)."""
    form = {"grant_type": "authorization_code", "code": code, "redirect_uri": settings.sso_redirect_uri}
    if settings.sso_pkce:
        form["code_verifier"] = verifier
    request = urllib.request.Request(
        f"{settings.sso_base_url}/auth/token",
        data=urllib.parse.urlencode(form).encode(),
        headers={"Authorization": _basic_auth(), "Content-Type": "application/x-www-form-urlencoded",
                 "Accept": "application/json"},
        method="POST",
    )
    return _call(request)


def fetch_userinfo(access_token: str) -> dict:
    """GET /resources/userinfo: claims for the scopes the user allowed."""
    request = urllib.request.Request(
        f"{settings.sso_base_url}/resources/userinfo",
        headers={"Authorization": f"Bearer {access_token}", "Accept": "application/json"},
    )
    return _call(request)


@dataclass
class Identity:
    subject: str  # stable id: the SSO username (OIDC "sub")
    account_type: str | None  # student, personnel, templecturer, ...
    email: str | None
    student_number: str | None  # 13 digits, students only
    name: str | None


def _student_number(*candidates: str | None) -> str | None:
    for value in candidates:
        digits = "".join(ch for ch in (value or "") if ch.isdigit())
        if len(digits) == 13:
            return digits
    return None


def identity(token: dict, info: dict) -> Identity:
    """Read who signed in from the token response and the userinfo answer.

    userinfo has two shapes: OIDC claims (scope openid: sub, email, kmutnb_*) or, without openid,
    one object per scope (profile, student_info, ...). Both are read."""
    profile = info.get("profile") or {}
    token_user = token.get("user_info") or {}
    student = info.get("kmutnb_student_info") or info.get("student_info") or {}
    username = (info.get("preferred_username") or info.get("sub") or profile.get("username")
                or token_user.get("username"))
    if not username:
        raise SsoError("userinfo has no username")
    account_type = (info.get("kmutnb_account_type") or profile.get("account_type")
                    or token_user.get("account_type"))
    email = info.get("email") or profile.get("email")
    # students sign in as "s" + their 13-digit number; REG's stu_code is preferred when it came back
    number = _student_number(student.get("stu_code"), username) if account_type in (None, "student") else None
    name = info.get("name") or profile.get("display_name") or token_user.get("display_name")
    return Identity(subject=str(info.get("sub") or username).lower(), account_type=account_type,
                    email=email.strip().lower() if email else None, student_number=number, name=name)
