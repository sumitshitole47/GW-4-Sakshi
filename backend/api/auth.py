"""
Stateless HMAC-SHA256 officer authentication and RBAC for SAKSHI.

Uses 100% synthetic demo personas styled after Parichay / DSC department logins.
No database state or external JWT packages are required so Render free-tier
restarts do not invalidate active 24-hour sessions.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
from typing import Any, Dict, List, Optional

from fastapi import Header, HTTPException

TOKEN_TTL_SECONDS = 24 * 60 * 60  # 24 hours


def _get_auth_secret() -> bytes:
    return os.getenv("SAKSHI_AUTH_SECRET", "sakshi-incursion-2027-demo-secret").encode("utf-8")


DEMO_OFFICERS: List[Dict[str, Any]] = [
    {
        "officer_id": "MH-REV-01",
        "passcode": "sakshi-rev-2027",
        "name": "Rajesh Kulkarni (Synthetic)",
        "title": "Tehsildar / Revenue Officer — Pune",
        "role": "DEPT_OFFICER",
        "allowed_depts": ["REV-LAND"],
        "bound_key_id": "mh-rev-land-key-1",
    },
    {
        "officer_id": "MH-RTI-01",
        "passcode": "sakshi-rti-2027",
        "name": "Meera Joshi (Synthetic)",
        "title": "Public Information Officer (PIO)",
        "role": "DEPT_OFFICER",
        "allowed_depts": ["RTI-REPLY"],
        "bound_key_id": "mh-rti-reply-key-1",
    },
    {
        "officer_id": "MH-MUN-01",
        "passcode": "sakshi-mun-2027",
        "name": "Suresh Patil (Synthetic)",
        "title": "Municipal Registrar — PMC",
        "role": "DEPT_OFFICER",
        "allowed_depts": ["MUN-CERT"],
        "bound_key_id": "mh-mun-cert-key-1",
    },
    {
        "officer_id": "MH-PWD-01",
        "passcode": "sakshi-pwd-2027",
        "name": "Vikram Deshmukh (Synthetic)",
        "title": "Executive Engineer — PWD Tenders",
        "role": "DEPT_OFFICER",
        "allowed_depts": ["TENDER-PWD"],
        "bound_key_id": "mh-tender-pwd-key-1",
    },
    {
        "officer_id": "MH-ADMIN-01",
        "passcode": "sakshi-admin-2027",
        "name": "Dr. Anjali Rao (Synthetic)",
        "title": "Chief Nodal Officer (All Depts + Keys)",
        "role": "CHIEF_ADMIN",
        "allowed_depts": ["REV-LAND", "RTI-REPLY", "MUN-CERT", "TENDER-PWD"],
        "bound_key_id": "mh-log-key-1",
    },
]

_OFFICERS_BY_ID: Dict[str, Dict[str, Any]] = {
    o["officer_id"]: o for o in DEMO_OFFICERS
}


def public_officer_dict(officer: Dict[str, Any], include_demo_passcode: bool = False) -> Dict[str, Any]:
    data: Dict[str, Any] = {
        "officer_id": officer["officer_id"],
        "name": officer["name"],
        "title": officer["title"],
        "role": officer["role"],
        "allowed_depts": list(officer["allowed_depts"]),
        "bound_key_id": officer["bound_key_id"],
        "is_synthetic": True,
    }
    if include_demo_passcode:
        data["demo_passcode"] = officer["passcode"]
    return data


def list_demo_officers() -> List[Dict[str, Any]]:
    return [public_officer_dict(o, include_demo_passcode=True) for o in DEMO_OFFICERS]


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(encoded + padding)


def _sign_payload(payload_b64: str) -> str:
    mac = hmac.new(_get_auth_secret(), payload_b64.encode("ascii"), hashlib.sha256).digest()
    return _b64url_encode(mac)


def create_session_token(officer: Dict[str, Any]) -> tuple[str, int]:
    now = int(time.time())
    expires_at = now + TOKEN_TTL_SECONDS
    payload = {
        "sub": officer["officer_id"],
        "role": officer["role"],
        "allowed_depts": list(officer["allowed_depts"]),
        "bound_key_id": officer["bound_key_id"],
        "iat": now,
        "exp": expires_at,
    }
    payload_bytes = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    payload_b64 = _b64url_encode(payload_bytes)
    sig_b64 = _sign_payload(payload_b64)
    return f"{payload_b64}.{sig_b64}", expires_at


def authenticate_officer(officer_id: str, passcode: str) -> Dict[str, Any]:
    normalized_id = officer_id.strip().upper()
    record = _OFFICERS_BY_ID.get(normalized_id)
    # Constant-time comparison even when officer_id is unknown
    expected_passcode = record["passcode"] if record is not None else "__invalid__"
    matches = hmac.compare_digest(passcode.encode("utf-8"), expected_passcode.encode("utf-8"))
    if record is None or not matches:
        raise HTTPException(status_code=401, detail="Invalid officer ID or passcode.")

    token, expires_at = create_session_token(record)
    return {
        "token": token,
        "expires_at": expires_at,
        "officer": public_officer_dict(record),
    }


def verify_session_token(token: str) -> Dict[str, Any]:
    parts = token.strip().split(".")
    if len(parts) != 2 or not parts[0] or not parts[1]:
        raise HTTPException(status_code=401, detail="Invalid session token format.")

    payload_b64, sig_b64 = parts
    expected_sig = _sign_payload(payload_b64)
    if not hmac.compare_digest(sig_b64, expected_sig):
        raise HTTPException(status_code=401, detail="Invalid session token signature.")

    try:
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        raise HTTPException(status_code=401, detail="Malformed session token payload.")

    exp = payload.get("exp")
    if not isinstance(exp, int) or exp <= int(time.time()):
        raise HTTPException(status_code=401, detail="Session token has expired. Please sign in again.")

    officer_id = payload.get("sub")
    record = _OFFICERS_BY_ID.get(str(officer_id))
    if record is None:
        raise HTTPException(status_code=401, detail="Unknown officer identity in token.")

    return public_officer_dict(record)


def get_current_officer(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    if not authorization:
        raise HTTPException(
            status_code=401,
            detail="Authentication required. Sign in through the Department Officer portal.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(
            status_code=401,
            detail="Invalid Authorization header. Expected 'Bearer <token>'.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return verify_session_token(token)


def assert_dept_access(officer: Dict[str, Any], dept: str) -> None:
    allowed = officer.get("allowed_depts", [])
    if dept not in allowed:
        allowed_label = ", ".join(allowed) if allowed else "none"
        raise HTTPException(
            status_code=403,
            detail=(
                f"Forbidden: {officer['officer_id']} ({allowed_label}) is not authorized "
                f"to modify records or keys for department '{dept}'."
            ),
        )


def require_admin(officer: Dict[str, Any]) -> None:
    if officer.get("role") != "CHIEF_ADMIN":
        raise HTTPException(
            status_code=403,
            detail="Forbidden: Chief Nodal Officer (CHIEF_ADMIN) role is required for this action.",
        )
