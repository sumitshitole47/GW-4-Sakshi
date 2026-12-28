"""
SAKSHI (साक्षी) FastAPI Backend.

Exposes the transparency log, citizen proofs, selective disclosure,
DPDP crypto-shredding, key lifecycle, independent monitor, QR-gossip,
cross-state federation, red-team lab, and live RFC 6962 benchmark APIs.
"""
from __future__ import annotations

import io
import json
import logging
import os
import threading
from typing import Any, Dict, List, Literal, Optional

import qrcode
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field, field_validator

logger = logging.getLogger("sakshi.api")
_compute_lock = threading.Lock()

MAX_RECORD_ID_LEN = 120
MAX_FIELDS_COUNT = 30
MAX_FIELD_KEY_LEN = 80
MAX_FIELD_VALUE_LEN = 2_000
MAX_FIELDS_JSON_BYTES = 20_000

from api.auth import (
    assert_dept_access,
    authenticate_officer,
    build_issuer_authority,
    get_current_officer,
    list_demo_officers,
    require_admin,
    resolve_default_issuer_authority,
)
from storage import SakshiEngine
from tests.bench import run_benchmark
from tests.fuzz_attacks import run_suite

# ---------------------------------------------------------------------------
# App & CORS
# ---------------------------------------------------------------------------
app = FastAPI(
    title="SAKSHI Bharat Trust Log API",
    version="2.0.0",
    description="Zero-PII verifiable transparency log for public records (GDG DIT x INCURSION 2027).",
)

_raw_cors_origins = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:3000,http://127.0.0.1:3000",
)
_parsed_cors_origins = [
    origin.strip() for origin in _raw_cors_origins.split(",") if origin.strip()
]
if _raw_cors_origins.strip() == "*" or "*" in _parsed_cors_origins:
    _cors_allow_origins = ["*"]
    _cors_allow_credentials = False
else:
    _cors_allow_origins = _parsed_cors_origins or [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]
    _cors_allow_credentials = True

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_allow_origins,
    allow_credentials=_cors_allow_credentials,
    allow_methods=["*"],
    allow_headers=["*"],
)

engine = SakshiEngine()


def _ensure_issuer_authority(item: Dict[str, Any]) -> Dict[str, Any]:
    """Guarantee every API response carries complete public issuing authority metadata."""
    existing = item.get("issuer_authority")
    dept = str(item.get("dept", ""))
    entry = item.get("entry") if isinstance(item.get("entry"), dict) else {}
    kid = str(item.get("issuer_kid") or entry.get("kid") or "")
    if isinstance(existing, dict) and existing.get("office_address") and existing.get("officer_name"):
        if kid and not existing.get("key_id"):
            item["issuer_authority"] = {**existing, "key_id": kid}
        return item
    item["issuer_authority"] = resolve_default_issuer_authority(dept, key_id=kid or None)
    return item


# ---------------------------------------------------------------------------
# Safe Global Error Handlers (never leak Python tracebacks or secrets)
# ---------------------------------------------------------------------------
@app.exception_handler(KeyError)
async def _key_error_handler(_: Request, exc: KeyError) -> JSONResponse:
    msg = exc.args[0] if exc.args else "Resource not found"
    return JSONResponse(status_code=404, content={"detail": str(msg)})


@app.exception_handler(ValueError)
async def _value_error_handler(_: Request, exc: ValueError) -> JSONResponse:
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(PermissionError)
async def _permission_error_handler(_: Request, exc: PermissionError) -> JSONResponse:
    return JSONResponse(status_code=403, content={"detail": str(exc)})


@app.exception_handler(Exception)
async def _unhandled_error_handler(_: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled exception in SAKSHI API: %s", exc)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


def _extract_pii_access(
    record_id: str,
    dept: Optional[str],
    h: Optional[str],
    holder_token: Optional[str],
    x_holder_token: Optional[str],
    authorization: Optional[str],
) -> tuple[Optional[str], bool]:
    """Resolve optional holder token and check whether caller holds authorized officer RBAC."""
    resolved_token = (holder_token or h or x_holder_token or "").strip() or None
    pii_authorized = False
    if authorization:
        try:
            officer = get_current_officer(authorization)
            if officer.get("role") == "CHIEF_ADMIN":
                pii_authorized = True
            else:
                try:
                    _, resolved_dept = engine.resolve_record_location(record_id, dept)
                    if resolved_dept in officer.get("allowed_depts", []):
                        pii_authorized = True
                except KeyError:
                    pass
        except HTTPException:
            # Stale or invalid bearer token degrades to anonymous (does not block public proof check)
            pii_authorized = False
    return resolved_token, pii_authorized


def _validate_fields_dict(value: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(value, dict) or len(value) == 0:
        raise ValueError("fields must be a non-empty object")
    if len(value) > MAX_FIELDS_COUNT:
        raise ValueError(f"fields cannot exceed {MAX_FIELDS_COUNT} keys (got {len(value)})")
    normalized: Dict[str, str] = {}
    for raw_k, raw_v in value.items():
        k = str(raw_k).strip()
        if not k:
            raise ValueError("field keys must be non-empty")
        if len(k) > MAX_FIELD_KEY_LEN:
            raise ValueError(f"field key '{k[:24]}…' exceeds {MAX_FIELD_KEY_LEN} characters")
        v = str(raw_v)
        if len(v) > MAX_FIELD_VALUE_LEN:
            raise ValueError(f"field '{k}' value exceeds {MAX_FIELD_VALUE_LEN} characters (got {len(v)})")
        normalized[k] = v
    total_bytes = len(json.dumps(normalized, ensure_ascii=False).encode("utf-8"))
    if total_bytes > MAX_FIELDS_JSON_BYTES:
        raise ValueError(f"total serialized fields exceed {MAX_FIELDS_JSON_BYTES} bytes (got {total_bytes})")
    return normalized


# ---------------------------------------------------------------------------
# Pydantic Models
# ---------------------------------------------------------------------------
class OfficerLoginRequest(BaseModel):
    officer_id: str = Field(..., min_length=1, examples=["MH-REV-01"])
    passcode: str = Field(..., min_length=1)


class GeoEvidenceInput(BaseModel):
    image_data_url: str = Field(..., min_length=1)
    sha256_hex: Optional[str] = None
    lat: float
    lng: float
    accuracy_m: Optional[float] = None
    captured_at: Optional[str] = None
    location_label: Optional[str] = ""
    capture_mode: Optional[str] = "upload"


class IssueRecordRequest(BaseModel):
    dept: str = Field(..., min_length=1, examples=["REV-LAND"])
    record_id: str = Field(..., min_length=1, max_length=MAX_RECORD_ID_LEN, examples=["7-12/PUNE/2026/9001"])
    fields: Dict[str, Any] = Field(..., min_length=1)
    issued_at: Optional[int] = None
    geo_evidence: Optional[GeoEvidenceInput] = None

    @field_validator("record_id")
    @classmethod
    def _strip_record_id(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("record_id must be non-empty")
        if len(s) > MAX_RECORD_ID_LEN:
            raise ValueError(f"record_id must be at most {MAX_RECORD_ID_LEN} characters")
        return s

    @field_validator("fields")
    @classmethod
    def _limit_fields(cls, v: Dict[str, Any]) -> Dict[str, Any]:
        return _validate_fields_dict(v)


class CorrectRecordRequest(BaseModel):
    fields: Dict[str, Any] = Field(..., min_length=1)
    dept: Optional[str] = None
    issued_at: Optional[int] = None
    geo_evidence: Optional[GeoEvidenceInput] = None

    @field_validator("fields")
    @classmethod
    def _limit_fields(cls, v: Dict[str, Any]) -> Dict[str, Any]:
        return _validate_fields_dict(v)


class RevokeRecordRequest(BaseModel):
    reason: str = Field(default="Revoked by issuing authority", min_length=1, max_length=500)
    dept: Optional[str] = None
    issued_at: Optional[int] = None


class DisclosureRequest(BaseModel):
    reveal_keys: List[str] = Field(..., min_length=1)
    dept: Optional[str] = None
    version: Optional[int] = None
    holder_token: Optional[str] = None
    h: Optional[str] = None


class VerifyDisclosureRequest(BaseModel):
    bundle: Dict[str, Any]
    record_commit: Optional[str] = None
    expected_record_commit: Optional[str] = None


class ShredRecordRequest(BaseModel):
    dept: Optional[str] = None
    version: Optional[int] = None


class OnlineVerifyRequest(BaseModel):
    record_id: str = Field(..., min_length=1, max_length=MAX_RECORD_ID_LEN)
    dept: Optional[str] = None
    version: Optional[int] = None
    entry_json: Optional[str] = None
    leaf_index: Optional[int] = None
    holder_token: Optional[str] = None
    h: Optional[str] = None


class RotateKeyRequest(BaseModel):
    dept: str = Field(..., min_length=1)
    new_key_id: str = Field(..., min_length=1)
    revoke_old: bool = False
    reason: str = "Scheduled key rotation"


class RevokeKeyRequest(BaseModel):
    dept: str = Field(..., min_length=1)
    key_id: str = Field(..., min_length=1)
    reason: str = "Key compromised"


class MonitorAuditRequest(BaseModel):
    origin: Optional[str] = None


class GossipCompareRequest(BaseModel):
    qr_a: str = Field(..., min_length=1)
    qr_b: str = Field(..., min_length=1)
    fetch_consistency: bool = True


class FederationAnchorRequest(BaseModel):
    direction: Literal["mh_to_ka", "ka_to_mh"] = "mh_to_ka"


AttackType = Literal[
    "backdate_entry",
    "modify_content",
    "delete_record",
    "reorder_records",
    "post_revocation_forgery",
    "split_view_fork",
]


class RedTeamAttackRequest(BaseModel):
    attack_type: AttackType
    target_record_id: Optional[str] = None


class FuzzRequest(BaseModel):
    trials: int = Field(default=100, ge=16, le=100)
    honest_trials: int = Field(default=40, ge=10, le=50)


class BenchmarkRequest(BaseModel):
    records: int = Field(default=100_000, ge=100, le=100_000)
    probes: int = Field(default=500, ge=10, le=500)


# ---------------------------------------------------------------------------
# Simulated Parichay / DSC Officer Auth & Health & Keys
# ---------------------------------------------------------------------------
@app.get("/api/auth/demo-officers")
def get_demo_officers() -> Dict[str, Any]:
    officers = list_demo_officers()
    return {"officers": officers, "count": len(officers), "is_synthetic": True}


@app.post("/api/auth/login")
def post_auth_login(body: OfficerLoginRequest) -> Dict[str, Any]:
    return authenticate_officer(body.officer_id, body.passcode)


@app.get("/api/auth/me")
def get_auth_me(officer: Dict[str, Any] = Depends(get_current_officer)) -> Dict[str, Any]:
    return officer


@app.get("/api/health")
def get_health() -> Dict[str, Any]:
    return engine.health()


@app.get("/api/keys")
def get_keys(entity: Optional[str] = Query(default=None)) -> Dict[str, Any]:
    keys = engine.list_keys(entity=entity)
    return {"keys": keys, "count": len(keys)}


@app.post("/api/keys/rotate")
def post_rotate_key(
    body: RotateKeyRequest,
    officer: Dict[str, Any] = Depends(get_current_officer),
) -> Dict[str, Any]:
    if body.dept.startswith("LOG:"):
        require_admin(officer)
    else:
        assert_dept_access(officer, body.dept)
    return engine.rotate_key(
        dept=body.dept,
        new_key_id=body.new_key_id,
        revoke_old=body.revoke_old,
        reason=body.reason,
    )


@app.post("/api/keys/revoke")
def post_revoke_key(
    body: RevokeKeyRequest,
    officer: Dict[str, Any] = Depends(get_current_officer),
) -> Dict[str, Any]:
    if body.dept.startswith("LOG:"):
        require_admin(officer)
    else:
        assert_dept_access(officer, body.dept)
    return engine.revoke_key(
        dept=body.dept,
        key_id=body.key_id,
        reason=body.reason,
    )


# ---------------------------------------------------------------------------
# Records — Static Routes & Query-Param Aliases FIRST
# ---------------------------------------------------------------------------
@app.get("/api/records")
def list_records(dept: Optional[str] = Query(default=None)) -> Dict[str, Any]:
    records = [_ensure_issuer_authority(r) for r in engine.list_records(dept=dept)]
    return {"records": records, "count": len(records)}


@app.get("/api/record/demo-holder-token")
def get_demo_holder_token_query(
    record_id: str = Query(..., min_length=1, max_length=MAX_RECORD_ID_LEN),
    dept: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    return engine.get_demo_holder_token(record_id=record_id, dept=dept)


@app.get("/api/record/proof")
def get_record_proof_query(
    record_id: str = Query(..., min_length=1, max_length=MAX_RECORD_ID_LEN),
    dept: Optional[str] = Query(default=None),
    version: Optional[int] = Query(default=None),
    h: Optional[str] = Query(default=None),
    holder_token: Optional[str] = Query(default=None),
    x_holder_token: Optional[str] = Header(default=None, alias="X-Holder-Token"),
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    resolved_token, pii_authorized = _extract_pii_access(
        record_id, dept, h, holder_token, x_holder_token, authorization
    )
    return _ensure_issuer_authority(
        engine.get_record_proof(
            record_id=record_id,
            dept=dept,
            version=version,
            holder_token=resolved_token,
            pii_authorized=pii_authorized,
        )
    )


@app.post("/api/records/issue", status_code=201)
def post_issue_record(
    body: IssueRecordRequest,
    officer: Dict[str, Any] = Depends(get_current_officer),
) -> Dict[str, Any]:
    assert_dept_access(officer, body.dept)
    str_fields = {str(k): str(v) for k, v in body.fields.items()}
    return _ensure_issuer_authority(
        engine.issue_record(
            dept=body.dept,
            record_id=body.record_id,
            fields=str_fields,
            issued_at=None,  # server clock only
            issuer_authority=build_issuer_authority(officer),
            geo_evidence=body.geo_evidence.model_dump() if body.geo_evidence else None,
        )
    )


@app.post("/api/records/verify-disclosure")
def post_verify_disclosure(body: VerifyDisclosureRequest) -> Dict[str, Any]:
    expected = body.expected_record_commit or body.record_commit
    if not expected:
        raise HTTPException(
            status_code=400,
            detail="Either 'record_commit' or 'expected_record_commit' is required.",
        )
    return engine.verify_disclosure(bundle=body.bundle, expected_record_commit=expected)


@app.post("/api/record/correct")
def post_correct_record_query(
    body: CorrectRecordRequest,
    record_id: str = Query(..., min_length=1),
    dept: Optional[str] = Query(default=None),
    officer: Dict[str, Any] = Depends(get_current_officer),
) -> Dict[str, Any]:
    _, resolved_dept = engine.resolve_record_location(record_id, body.dept or dept)
    assert_dept_access(officer, resolved_dept)
    str_fields = {str(k): str(v) for k, v in body.fields.items()}
    return _ensure_issuer_authority(
        engine.correct_record(
            record_id=record_id,
            fields=str_fields,
            dept=resolved_dept,
            issued_at=None,  # server clock only
            issuer_authority=build_issuer_authority(officer),
            geo_evidence=body.geo_evidence.model_dump() if body.geo_evidence else None,
        )
    )


@app.post("/api/record/revoke")
def post_revoke_record_query(
    record_id: str = Query(..., min_length=1),
    dept: Optional[str] = Query(default=None),
    body: Optional[RevokeRecordRequest] = None,
    officer: Dict[str, Any] = Depends(get_current_officer),
) -> Dict[str, Any]:
    req = body or RevokeRecordRequest()
    _, resolved_dept = engine.resolve_record_location(record_id, req.dept or dept)
    assert_dept_access(officer, resolved_dept)
    return _ensure_issuer_authority(
        engine.revoke_record(
            record_id=record_id,
            reason=req.reason,
            dept=resolved_dept,
            issued_at=None,
            issuer_authority=build_issuer_authority(officer),
        )
    )


@app.post("/api/record/disclosure")
def post_disclosure_query(
    body: DisclosureRequest,
    record_id: str = Query(..., min_length=1, max_length=MAX_RECORD_ID_LEN),
    dept: Optional[str] = Query(default=None),
    h: Optional[str] = Query(default=None),
    holder_token: Optional[str] = Query(default=None),
    x_holder_token: Optional[str] = Header(default=None, alias="X-Holder-Token"),
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    resolved_dept = body.dept or dept
    resolved_token, pii_authorized = _extract_pii_access(
        record_id,
        resolved_dept,
        body.h or h,
        body.holder_token or holder_token,
        x_holder_token,
        authorization,
    )
    return engine.create_disclosure(
        record_id=record_id,
        reveal_keys=body.reveal_keys,
        dept=resolved_dept,
        version=body.version,
        holder_token=resolved_token,
        pii_authorized=pii_authorized,
    )


@app.post("/api/record/shred")
def post_shred_record_query(
    record_id: str = Query(..., min_length=1),
    dept: Optional[str] = Query(default=None),
    version: Optional[int] = Query(default=None),
    body: Optional[ShredRecordRequest] = None,
    officer: Dict[str, Any] = Depends(get_current_officer),
) -> Dict[str, Any]:
    req = body or ShredRecordRequest()
    _, resolved_dept = engine.resolve_record_location(record_id, req.dept or dept)
    assert_dept_access(officer, resolved_dept)
    return engine.shred_record(
        record_id=record_id,
        dept=resolved_dept,
        version=req.version if req.version is not None else version,
    )


# ---------------------------------------------------------------------------
# Records — Path-Param Routes ({record_id:path} supports slashes like 7-12/PUNE/2026/0042)
# ---------------------------------------------------------------------------
@app.get("/api/records/{record_id:path}/demo-holder-token")
def get_demo_holder_token(
    record_id: str,
    dept: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    return engine.get_demo_holder_token(record_id=record_id, dept=dept)


@app.get("/api/records/{record_id:path}/proof")
def get_record_proof(
    record_id: str,
    dept: Optional[str] = Query(default=None),
    version: Optional[int] = Query(default=None),
    h: Optional[str] = Query(default=None),
    holder_token: Optional[str] = Query(default=None),
    x_holder_token: Optional[str] = Header(default=None, alias="X-Holder-Token"),
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    resolved_token, pii_authorized = _extract_pii_access(
        record_id, dept, h, holder_token, x_holder_token, authorization
    )
    return _ensure_issuer_authority(
        engine.get_record_proof(
            record_id=record_id,
            dept=dept,
            version=version,
            holder_token=resolved_token,
            pii_authorized=pii_authorized,
        )
    )


@app.post("/api/records/{record_id:path}/correct")
def post_correct_record(
    record_id: str,
    body: CorrectRecordRequest,
    dept: Optional[str] = Query(default=None),
    officer: Dict[str, Any] = Depends(get_current_officer),
) -> Dict[str, Any]:
    _, resolved_dept = engine.resolve_record_location(record_id, body.dept or dept)
    assert_dept_access(officer, resolved_dept)
    str_fields = {str(k): str(v) for k, v in body.fields.items()}
    return _ensure_issuer_authority(
        engine.correct_record(
            record_id=record_id,
            fields=str_fields,
            dept=resolved_dept,
            issued_at=None,  # server clock only
            issuer_authority=build_issuer_authority(officer),
            geo_evidence=body.geo_evidence.model_dump() if body.geo_evidence else None,
        )
    )


@app.post("/api/records/{record_id:path}/revoke")
def post_revoke_record(
    record_id: str,
    dept: Optional[str] = Query(default=None),
    body: Optional[RevokeRecordRequest] = None,
    officer: Dict[str, Any] = Depends(get_current_officer),
) -> Dict[str, Any]:
    req = body or RevokeRecordRequest()
    _, resolved_dept = engine.resolve_record_location(record_id, req.dept or dept)
    assert_dept_access(officer, resolved_dept)
    return _ensure_issuer_authority(
        engine.revoke_record(
            record_id=record_id,
            reason=req.reason,
            dept=resolved_dept,
            issued_at=None,
            issuer_authority=build_issuer_authority(officer),
        )
    )


@app.post("/api/records/{record_id:path}/disclosure")
def post_create_disclosure(
    record_id: str,
    body: DisclosureRequest,
    dept: Optional[str] = Query(default=None),
    h: Optional[str] = Query(default=None),
    holder_token: Optional[str] = Query(default=None),
    x_holder_token: Optional[str] = Header(default=None, alias="X-Holder-Token"),
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    resolved_dept = body.dept or dept
    resolved_token, pii_authorized = _extract_pii_access(
        record_id,
        resolved_dept,
        body.h or h,
        body.holder_token or holder_token,
        x_holder_token,
        authorization,
    )
    return engine.create_disclosure(
        record_id=record_id,
        reveal_keys=body.reveal_keys,
        dept=resolved_dept,
        version=body.version,
        holder_token=resolved_token,
        pii_authorized=pii_authorized,
    )


@app.post("/api/records/{record_id:path}/shred")
def post_shred_record(
    record_id: str,
    dept: Optional[str] = Query(default=None),
    version: Optional[int] = Query(default=None),
    body: Optional[ShredRecordRequest] = None,
    officer: Dict[str, Any] = Depends(get_current_officer),
) -> Dict[str, Any]:
    req = body or ShredRecordRequest()
    _, resolved_dept = engine.resolve_record_location(record_id, req.dept or dept)
    assert_dept_access(officer, resolved_dept)
    return engine.shred_record(
        record_id=record_id,
        dept=resolved_dept,
        version=req.version if req.version is not None else version,
    )


# ---------------------------------------------------------------------------
# Online Verification, Monitor, QR-Gossip & Federation
# ---------------------------------------------------------------------------
@app.get("/api/verify/online")
def get_verify_online(
    record_id: str = Query(..., min_length=1, max_length=MAX_RECORD_ID_LEN),
    dept: Optional[str] = Query(default=None),
    version: Optional[int] = Query(default=None),
    h: Optional[str] = Query(default=None),
    holder_token: Optional[str] = Query(default=None),
    x_holder_token: Optional[str] = Header(default=None, alias="X-Holder-Token"),
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    resolved_token, pii_authorized = _extract_pii_access(
        record_id, dept, h, holder_token, x_holder_token, authorization
    )
    return _ensure_issuer_authority(
        engine.verify_online(
            record_id=record_id,
            dept=dept,
            version=version,
            holder_token=resolved_token,
            pii_authorized=pii_authorized,
        )
    )


@app.post("/api/verify/online")
def post_verify_online(
    body: OnlineVerifyRequest,
    h: Optional[str] = Query(default=None),
    holder_token: Optional[str] = Query(default=None),
    x_holder_token: Optional[str] = Header(default=None, alias="X-Holder-Token"),
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    resolved_token, pii_authorized = _extract_pii_access(
        body.record_id,
        body.dept,
        body.h or h,
        body.holder_token or holder_token,
        x_holder_token,
        authorization,
    )
    return _ensure_issuer_authority(
        engine.verify_online(
            record_id=body.record_id,
            dept=body.dept,
            version=body.version,
            entry_json=body.entry_json,
            leaf_index=body.leaf_index,
            holder_token=resolved_token,
            pii_authorized=pii_authorized,
        )
    )


@app.get("/api/log/checkpoint")
def get_log_checkpoint(origin: Optional[str] = Query(default=None)) -> Dict[str, Any]:
    return engine.get_latest_checkpoint_bundle(origin=origin)


@app.get("/api/log/consistency")
def get_log_consistency(
    old_size: int = Query(..., ge=0),
    new_size: Optional[int] = Query(default=None, ge=0),
    origin: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    return engine.get_consistency_proof(
        old_size=old_size,
        new_size=new_size,
        origin=origin,
    )


@app.get("/api/monitor/status")
def get_monitor_status(origin: Optional[str] = Query(default=None)) -> Dict[str, Any]:
    return engine.get_monitor_status(origin=origin)


@app.post("/api/monitor/audit")
def post_monitor_audit(
    origin: Optional[str] = Query(default=None),
    body: Optional[MonitorAuditRequest] = None,
) -> Dict[str, Any]:
    target = (body.origin if body and body.origin else None) or origin
    return engine.run_monitor_audit(origin=target)


@app.post("/api/gossip/compare")
def post_gossip_compare(body: GossipCompareRequest) -> Dict[str, Any]:
    return engine.gossip_compare(
        qr_a=body.qr_a,
        qr_b=body.qr_b,
        fetch_consistency=body.fetch_consistency,
    )


@app.get("/api/federation/status")
def get_federation_status() -> Dict[str, Any]:
    return engine.get_federation_status()


@app.post("/api/federation/anchor")
def post_federation_anchor(
    body: Optional[FederationAnchorRequest] = None,
) -> Dict[str, Any]:
    req = body or FederationAnchorRequest()
    return engine.anchor_federation(direction=req.direction)


# ---------------------------------------------------------------------------
# Judge Red-Team Lab & Scale Benchmark
# ---------------------------------------------------------------------------
@app.post("/api/redteam/attack")
def post_redteam_attack(
    body: RedTeamAttackRequest,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    # split_view_fork leaves the database untouched; every other attack mutates it.
    if body.attack_type != "split_view_fork":
        require_admin(get_current_officer(authorization))
    return engine.run_redteam_attack(
        attack_type=body.attack_type,
        target_record_id=body.target_record_id,
    )


@app.post("/api/redteam/restore")
def post_redteam_restore(officer: Dict[str, Any] = Depends(get_current_officer)) -> Dict[str, Any]:
    require_admin(officer)
    return engine.restore_clean_state()


@app.post("/api/redteam/fuzz")
def post_redteam_fuzz(body: Optional[FuzzRequest] = None) -> Dict[str, Any]:
    # Purely in-memory compute route; capped and guarded against concurrent DoS.
    if not _compute_lock.acquire(blocking=False):
        raise HTTPException(
            status_code=429,
            detail="A compute job is already running. Please retry in a few seconds.",
        )
    try:
        req = body or FuzzRequest()
        return run_suite(attack_trials=req.trials, honest_trials=req.honest_trials)
    finally:
        _compute_lock.release()


@app.post("/api/benchmark/run")
def post_benchmark_run(body: Optional[BenchmarkRequest] = None) -> Dict[str, Any]:
    # Purely in-memory compute route; capped and guarded against concurrent DoS.
    if not _compute_lock.acquire(blocking=False):
        raise HTTPException(
            status_code=429,
            detail="A compute job is already running. Please retry in a few seconds.",
        )
    try:
        req = body or BenchmarkRequest()
        return run_benchmark(n=req.records, probes=req.probes)
    finally:
        _compute_lock.release()


# ---------------------------------------------------------------------------
# QR Code PNG Helper
# ---------------------------------------------------------------------------
@app.get("/api/qr")
def get_qr_png(payload: str = Query(..., min_length=1, max_length=2048)) -> Response:
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=2,
    )
    qr.add_data(payload)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0F172A", back_color="#FFFFFF")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return Response(content=buf.getvalue(), media_type="image/png")
