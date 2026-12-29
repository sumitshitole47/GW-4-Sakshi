export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL?.trim() || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export const OFFICER_SESSION_STORAGE_KEY = "sakshi_officer_session_v1";
export const OFFICER_SESSION_CLEARED_EVENT = "sakshi-officer-session-cleared";

export type OfficerRole = "DEPT_OFFICER" | "CHIEF_ADMIN";

export interface IssuerAuthority {
  officer_id: string;
  officer_name: string;
  designation: string;
  department_full_name: string;
  office_name: string;
  office_address: string;
  location: string;
  key_id: string;
}

export interface GeoEvidenceInput {
  image_data_url: string;
  sha256_hex: string;
  lat: number;
  lng: number;
  accuracy_m?: number | null;
  captured_at: string;
  location_label: string;
  capture_mode: "camera" | "upload";
}

export interface GeoEvidencePayload {
  sha256_hex: string;
  lat: number;
  lng: number;
  accuracy_m?: number | null;
  captured_at: string;
  location_label: string;
  capture_mode: "camera" | "upload" | string;
  size_bytes?: number;
  image_data_url: string | null;
  shredded: boolean;
  locked?: boolean;
}

export interface OfficerProfile {
  officer_id: string;
  name: string;
  title: string;
  designation?: string;
  department_full_name?: string;
  office_name?: string;
  office_address?: string;
  location?: string;
  role: OfficerRole;
  allowed_depts: string[];
  bound_key_id: string;
  is_synthetic?: boolean;
}

export interface DemoOfficerCard extends OfficerProfile {
  demo_passcode: string;
}

export interface DemoOfficersResponse {
  officers: DemoOfficerCard[];
  count: number;
  is_synthetic: boolean;
}

export interface OfficerLoginResponse {
  token: string;
  expires_at: number;
  officer: OfficerProfile;
}

export interface OfficerSession {
  token: string;
  expires_at: number;
  officer: OfficerProfile;
}

export function getStoredOfficerSession(): OfficerSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(OFFICER_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfficerSession>;
    if (
      !parsed ||
      typeof parsed.token !== "string" ||
      !parsed.token ||
      typeof parsed.expires_at !== "number" ||
      !parsed.officer ||
      typeof parsed.officer.officer_id !== "string"
    ) {
      window.sessionStorage.removeItem(OFFICER_SESSION_STORAGE_KEY);
      return null;
    }
    if (parsed.expires_at <= Math.floor(Date.now() / 1000)) {
      window.sessionStorage.removeItem(OFFICER_SESSION_STORAGE_KEY);
      return null;
    }
    return parsed as OfficerSession;
  } catch {
    return null;
  }
}

function saveOfficerSession(session: OfficerSession): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(OFFICER_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore storage errors
  }
}

export function logoutOfficer(emitEvent = false): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(OFFICER_SESSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  if (emitEvent) {
    window.dispatchEvent(new CustomEvent(OFFICER_SESSION_CLEARED_EVENT));
  }
}

function getAuthHeaders(): Record<string, string> {
  const session = getStoredOfficerSession();
  if (!session) return {};
  return { Authorization: `Bearer ${session.token}` };
}

// ---------------------------------------------------------------------------
// Error Handling
// ---------------------------------------------------------------------------
export class ApiError extends Error {
  status: number;
  detail: string;
  isNetworkError: boolean;

  constructor(
    message: string,
    status: number = 0,
    detail?: string,
    isNetworkError: boolean = false
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail ?? message;
    this.isNetworkError = isNetworkError;
  }
}

export function getFriendlyErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.isNetworkError) {
      return `Unable to reach the SAKSHI backend at ${API_BASE_URL}. Please ensure the FastAPI server is running.`;
    }
    return err.detail || err.message;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return "An unexpected error occurred.";
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  params?: Record<string, string | number | undefined | null>,
  requireAuth = false
): Promise<T> {
  const url = new URL(path, API_BASE_URL);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") {
        url.searchParams.set(k, String(v));
      }
    }
  }

  let res: Response;
  try {
    res = await fetch(url.toString(), {
      ...options,
      headers: {
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(requireAuth ? getAuthHeaders() : {}),
        ...(options.headers ?? {}),
      },
      cache: "no-store",
    });
  } catch (err) {
    const msg =
      err instanceof Error
        ? `Network error contacting ${API_BASE_URL}: ${err.message}`
        : `Unable to reach backend at ${API_BASE_URL}`;
    throw new ApiError(msg, 0, msg, true);
  }

  if (!res.ok) {
    let detail = `Request failed with status ${res.status}`;
    try {
      const data = await res.json();
      if (data && typeof data.detail === "string") {
        detail = data.detail;
      } else if (data && data.detail !== undefined) {
        detail = JSON.stringify(data.detail);
      }
    } catch {
      try {
        const text = await res.text();
        if (text) detail = text;
      } catch {
        // ignore body read error
      }
    }
    if (requireAuth && res.status === 401) {
      logoutOfficer(true);
      detail = "Session expired or unauthorized. Please sign in again.";
    }
    throw new ApiError(detail, res.status, detail, false);
  }

  return (await res.json()) as T;
}

// ---------------------------------------------------------------------------
// Exact Backend JSON Interfaces
// ---------------------------------------------------------------------------
export interface KeyRecordPublic {
  entity: string;
  key_id: string;
  public_key_hex: string;
  created_at: number;
  revoked_at: number | null;
  revocation_reason: string;
  is_active: boolean;
}

export interface CheckpointDict {
  origin: string;
  key_id: string;
  size: number;
  root_hex: string;
  ts: number;
  sig_hex: string;
  compact_bytes: number;
  qr_payload: string;
}

export interface LogEntryObj {
  dept: string;
  rid: string;
  v: number;
  status: string;
  commit: string;
  prev: string;
  at: number;
  kid: string;
  isig: string;
}

export interface FederationAnchorEntryObj {
  anchored_at: number;
  source_key_id: string;
  source_origin: string;
  source_root_hex: string;
  source_sig_hex: string;
  source_size: number;
  source_ts: number;
  status: "FEDERATION_ANCHOR";
  target_kid: string;
  target_origin: string;
  target_sig_hex: string;
}

export interface MerkleTraceStep {
  level: number;
  current_hex: string;
  sibling_hex: string;
  sibling_side: "left" | "right";
  parent_hex: string;
}

export interface MerkleInclusionTrace {
  leaf_index: number;
  tree_size: number;
  leaf_hash: string;
  root_hash: string;
  proof_length: number;
  steps: MerkleTraceStep[];
}

export interface TamperTrace {
  tampered_index: number;
  steps: MerkleTraceStep[];
  tree_size?: number;
  leaf_index?: number;
  leaf_hash?: string;
  root_hash?: string;
  proof_length?: number;
  alert?: string | null;
  expected_root_hex?: string | null;
  db_root_hex?: string;
  root_mismatch?: boolean;
}

export interface SmtProofDict {
  key_hex: string;
  value_hex: string | null;
  bitmask_hex: string;
  siblings_hex: string[];
  smt_root_hex: string;
}

export interface RecordHistoryItem {
  version: number;
  status: string;
  leaf_index: number;
  leaf_hash_hex: string;
  issued_at: number;
}

export interface HealthResponse {
  status: string;
  primary_origin: string;
  peer_origin: string;
  log_size: number;
  db_size: number;
  mh_root_hex: string;
  smt_root_hex: string;
  ka_log_size: number;
  ka_root_hex: string;
  monitor_status: "ALERT" | "HEALTHY" | string;
  monitor_alerts: number;
  peer_monitor_alerts: number;
  active_keys: KeyRecordPublic[];
  federation_anchors: number;
}

export interface KeysResponse {
  keys: KeyRecordPublic[];
  count: number;
}

export interface RotateKeyRequest {
  dept: string;
  new_key_id: string;
  revoke_old?: boolean;
  reason?: string;
}

export interface RotateKeyResponse {
  status: string;
  entity: string;
  new_key: KeyRecordPublic;
  revoke_old: boolean;
  reason: string;
  keys: KeyRecordPublic[];
}

export interface RevokeKeyRequest {
  dept: string;
  key_id: string;
  reason?: string;
}

export interface RevokeKeyResponse {
  status: string;
  entity: string;
  revoked_key: KeyRecordPublic;
  note: string;
  keys: KeyRecordPublic[];
}

export interface RecordSummary {
  origin: string;
  dept: string;
  record_id: string;
  latest_version: number;
  status: string;
  leaf_index: number;
  leaf_hash_hex: string;
  record_commit: string;
  issuer_kid: string;
  issued_at: number;
  is_shredded: boolean;
  has_geo_evidence?: boolean;
  is_demo_seeded?: boolean;
  issuer_authority?: IssuerAuthority | null;
  history: RecordHistoryItem[];
}

export interface RecordsListResponse {
  records: RecordSummary[];
  count: number;
}

export interface RecordProofResponse {
  origin: string;
  dept: string;
  record_id: string;
  version: number;
  latest_version: number;
  is_latest: boolean;
  status: string;
  latest_status: string;
  is_revoked: boolean;
  leaf_index: number;
  leaf_hash_hex: string;
  entry_json: string;
  entry: LogEntryObj;
  merkle_proof: string[];
  trace_inclusion_path: MerkleInclusionTrace | null;
  checkpoint: CheckpointDict;
  smt: {
    proof: SmtProofDict;
    is_latest_version: boolean;
    is_not_revoked: boolean;
    smt_root_hex: string;
  };
  keys: {
    issuer_public_key: KeyRecordPublic | null;
    log_public_key: KeyRecordPublic | null;
  };
  is_shredded: boolean;
  pii_unlocked: boolean;
  is_demo_seeded?: boolean;
  field_hashes?: Record<string, string>;
  fields: Record<string, string> | null;
  available_fields: string[];
  issuer_authority?: IssuerAuthority | null;
  geo_evidence?: GeoEvidencePayload | null;
  history: RecordHistoryItem[];
}

export interface DemoHolderTokenResponse {
  origin: string;
  dept: string;
  record_id: string;
  holder_token: string;
  is_demo_seeded: boolean;
}

export interface MonitorAlert {
  alert: string;
  index?: number;
  expected_leaf?: string;
  found_leaf?: string;
  db_size?: number;
  cp_size?: number;
  old_size?: number;
  new_size?: number;
  old_ts?: number;
  new_ts?: number;
  cp_root?: string;
  db_root?: string;
  old_root?: string;
  new_root?: string;
  expected_origin?: string;
  found_origin?: string;
  problems?: Array<[number, string]>;
  human_explanation: string;
  detected_at: number;
}

export interface MonitorAuditReport {
  alert: string | null;
  size?: number;
  root_hex?: string;
  human_explanation?: string;
  index?: number;
  detected_at?: number;
  [key: string]: unknown;
}

export interface MonitorAuditResult {
  origin: string;
  ok: boolean;
  report: MonitorAuditReport;
  tamper_trace: TamperTrace | null;
}

export interface RecordMutationResponse {
  origin: string;
  dept: string;
  record_id: string;
  version: number;
  status: string;
  leaf_index: number;
  leaf_hash_hex: string;
  record_commit: string;
  issuer_kid: string;
  issued_at: number;
  issuer_authority?: IssuerAuthority | null;
  geo_evidence?: GeoEvidencePayload | null;
  holder_token?: string | null;
  entry: LogEntryObj;
  checkpoint: CheckpointDict;
  smt_root_hex: string;
  monitor: MonitorAuditResult;
}

export interface IssueRecordRequest {
  dept: string;
  record_id: string;
  fields: Record<string, string>;
  issued_at?: number;
  geo_evidence?: GeoEvidenceInput | null;
}

export interface CorrectRecordRequest {
  fields: Record<string, string>;
  dept?: string;
  issued_at?: number;
  geo_evidence?: GeoEvidenceInput | null;
}

export interface RevokeRecordRequest {
  reason?: string;
  dept?: string;
  issued_at?: number;
}

export interface ShredRecordRequest {
  dept?: string;
  version?: number;
}

export interface ShredRecordResponse {
  status: string;
  origin: string;
  dept: string;
  record_id: string;
  shredded_versions: number;
  is_shredded: boolean;
  pii_readable: boolean;
  merkle_proof_still_valid: boolean;
  leaf_hash_hex: string;
  root_hex: string;
  note: string;
}

export interface OnlineVerifyRequest {
  record_id: string;
  dept?: string;
  version?: number;
  entry_json?: string;
  leaf_index?: number;
  holder_token?: string;
  h?: string;
}

export interface OnlineVerifyResponse {
  valid: boolean;
  origin: string;
  dept: string;
  record_id: string;
  version: number;
  issuer_kid?: string;
  issuer_authority?: IssuerAuthority | null;
  geo_evidence?: GeoEvidencePayload | null;
  is_shredded?: boolean;
  pii_unlocked?: boolean;
  is_demo_seeded?: boolean;
  field_hashes?: Record<string, string>;
  fields?: Record<string, string> | null;
  checks: {
    checkpoint_signature: boolean;
    merkle_inclusion: boolean;
    issuer_signature: boolean;
    issuer_key_detail: string;
    smt_is_latest_version: boolean;
    not_revoked: boolean;
  };
  checkpoint: CheckpointDict;
}

export interface MonitorStatusResponse {
  origin: string;
  status: "ALERT" | "HEALTHY" | string;
  mirror_size: number;
  db_size: number;
  audit_count: number;
  accepted_checkpoint: CheckpointDict | null;
  alerts: MonitorAlert[];
  total_alerts: number;
  tamper_trace: TamperTrace | null;
  fork_checkpoints: CheckpointDict[];
}

export interface MonitorAuditResponse extends MonitorAuditResult {
  monitor_status: MonitorStatusResponse;
}

export interface FederationNodeStatus {
  origin: string;
  size: number;
  checkpoint: CheckpointDict;
  smt_root_hex: string;
}

export interface FederationAnchorItem {
  id: number;
  source_origin: string;
  target_origin: string;
  anchor_index: number;
  entry: FederationAnchorEntryObj;
  source_cp: CheckpointDict;
  target_cp: CheckpointDict;
  anchored_at: number;
}

export interface FederationStatusResponse {
  mh: FederationNodeStatus;
  ka: FederationNodeStatus;
  anchors: FederationAnchorItem[];
  anchor_count: number;
}

export type FederationDirection = "mh_to_ka" | "ka_to_mh";

export interface FederationAnchorResponse {
  direction: FederationDirection;
  source_origin: string;
  target_origin: string;
  anchor_index: number;
  anchor_leaf_hex: string;
  source_checkpoint: CheckpointDict;
  target_checkpoint: CheckpointDict;
  inclusion_proof: string[];
  verified: boolean;
  detail: string;
}

// ---------------------------------------------------------------------------
// API Client Functions (using query-param aliases for record_id safety)
// ---------------------------------------------------------------------------
export async function getDemoOfficers(): Promise<DemoOfficersResponse> {
  return request<DemoOfficersResponse>("/api/auth/demo-officers");
}

export async function loginOfficer(
  officer_id: string,
  passcode: string
): Promise<OfficerLoginResponse> {
  const res = await request<OfficerLoginResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ officer_id, passcode }),
  });
  saveOfficerSession({
    token: res.token,
    expires_at: res.expires_at,
    officer: res.officer,
  });
  return res;
}

export async function getCurrentOfficer(): Promise<OfficerProfile> {
  return request<OfficerProfile>("/api/auth/me", {}, undefined, true);
}

export async function getHealth(): Promise<HealthResponse> {
  return request<HealthResponse>("/api/health");
}

export interface WaitForBackendOptions {
  maxWaitMs?: number;
  intervalMs?: number;
  signal?: AbortSignal;
  onAttempt?: (attempt: number, elapsedSec: number) => void;
}

const TRANSIENT_WAKE_STATUSES = new Set([502, 503, 504]);

/**
 * Poll `/api/health` on Render free-tier cold starts (network / 502 / 503 / 504)
 * until the backend returns 200 OK or `maxWaitMs` elapses.
 * Returns immediately with `true` when the backend is already awake.
 */
export async function waitForBackendReady({
  maxWaitMs = 55000,
  intervalMs = 2500,
  signal,
  onAttempt,
}: WaitForBackendOptions = {}): Promise<boolean> {
  const start = Date.now();
  let attempt = 0;

  while (Date.now() - start < maxWaitMs) {
    if (signal?.aborted) return false;
    attempt += 1;
    const elapsedSec = Math.floor((Date.now() - start) / 1000);
    onAttempt?.(attempt, elapsedSec);

    try {
      const res = await fetch(`${API_BASE_URL}/api/health`, {
        cache: "no-store",
        signal,
      });
      if (res.ok) return true;
      if (!TRANSIENT_WAKE_STATUSES.has(res.status)) return false;
    } catch {
      if (signal?.aborted) return false;
      // Transient network error while cloud container spins up — keep polling
    }

    const remaining = maxWaitMs - (Date.now() - start);
    if (remaining <= 0) break;
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, Math.min(intervalMs, remaining));
      if (signal) {
        signal.addEventListener(
          "abort",
          () => {
            window.clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      }
    });
  }

  return false;
}

export async function getKeys(entity?: string): Promise<KeysResponse> {
  return request<KeysResponse>("/api/keys", {}, { entity });
}

export async function rotateKey(body: RotateKeyRequest): Promise<RotateKeyResponse> {
  return request<RotateKeyResponse>(
    "/api/keys/rotate",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    undefined,
    true
  );
}

export async function revokeKey(body: RevokeKeyRequest): Promise<RevokeKeyResponse> {
  return request<RevokeKeyResponse>(
    "/api/keys/revoke",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    undefined,
    true
  );
}

export async function getRecords(dept?: string): Promise<RecordsListResponse> {
  return request<RecordsListResponse>("/api/records", {}, { dept });
}

export async function getRecordProof(
  recordId: string,
  opts?: { dept?: string; version?: number; holderToken?: string }
): Promise<RecordProofResponse> {
  return request<RecordProofResponse>(
    "/api/record/proof",
    { headers: getAuthHeaders() },
    {
      record_id: recordId,
      dept: opts?.dept,
      version: opts?.version,
      h: opts?.holderToken,
    }
  );
}

export async function getDemoHolderToken(
  recordId: string,
  dept?: string
): Promise<DemoHolderTokenResponse> {
  return request<DemoHolderTokenResponse>(
    "/api/record/demo-holder-token",
    {},
    {
      record_id: recordId,
      dept,
    }
  );
}

export async function issueRecord(
  body: IssueRecordRequest
): Promise<RecordMutationResponse> {
  return request<RecordMutationResponse>(
    "/api/records/issue",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    undefined,
    true
  );
}

export async function correctRecord(
  recordId: string,
  body: CorrectRecordRequest,
  dept?: string
): Promise<RecordMutationResponse> {
  return request<RecordMutationResponse>(
    "/api/record/correct",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    {
      record_id: recordId,
      dept: body.dept ?? dept,
    },
    true
  );
}

export async function revokeRecord(
  recordId: string,
  body: RevokeRecordRequest = {},
  dept?: string
): Promise<RecordMutationResponse> {
  return request<RecordMutationResponse>(
    "/api/record/revoke",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    {
      record_id: recordId,
      dept: body.dept ?? dept,
    },
    true
  );
}

export async function shredRecord(
  recordId: string,
  body: ShredRecordRequest = {},
  dept?: string,
  version?: number
): Promise<ShredRecordResponse> {
  return request<ShredRecordResponse>(
    "/api/record/shred",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    {
      record_id: recordId,
      dept: body.dept ?? dept,
      version: body.version ?? version,
    },
    true
  );
}

export async function verifyOnline(
  body: OnlineVerifyRequest
): Promise<OnlineVerifyResponse> {
  return request<OnlineVerifyResponse>("/api/verify/online", {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(body),
  });
}

export async function getMonitorStatus(
  origin?: string
): Promise<MonitorStatusResponse> {
  return request<MonitorStatusResponse>("/api/monitor/status", {}, { origin });
}

export async function runMonitorAudit(
  origin?: string
): Promise<MonitorAuditResponse> {
  return request<MonitorAuditResponse>(
    "/api/monitor/audit",
    {
      method: "POST",
      body: JSON.stringify(origin ? { origin } : {}),
    },
    { origin }
  );
}

export async function getFederationStatus(): Promise<FederationStatusResponse> {
  return request<FederationStatusResponse>("/api/federation/status");
}

export async function anchorFederation(
  direction: FederationDirection
): Promise<FederationAnchorResponse> {
  return request<FederationAnchorResponse>("/api/federation/anchor", {
    method: "POST",
    body: JSON.stringify({ direction }),
  });
}

// ---------------------------------------------------------------------------
// Selective Disclosure, Gossip, Red-Team Lab, Benchmark & QR Helpers
// ---------------------------------------------------------------------------
import type { DisclosureBundle } from "./crypto-offline";
export type { DisclosureBundle };

export interface DisclosureResponse {
  origin: string;
  dept: string;
  record_id: string;
  version: number;
  record_commit: string;
  bundle: DisclosureBundle;
  revealed_count: number;
  hidden_count: number;
}

export interface VerifyDisclosureResponse {
  valid: boolean;
  detail: string;
  expected_record_commit: string;
}

export interface GossipCompareResponse {
  status: "DIFFERENT_ORIGIN" | "BAD_SIGNATURE" | "OK" | "FORK" | "NEED_PROOF";
  detail: string;
  checkpoint_a: CheckpointDict;
  checkpoint_b: CheckpointDict;
  consistency_proof: string[] | null;
  fork_detected: boolean;
}

export type AttackType =
  | "backdate_entry"
  | "modify_content"
  | "delete_record"
  | "reorder_records"
  | "post_revocation_forgery"
  | "split_view_fork";

export interface RedTeamSakshiVerdict {
  detected: boolean;
  alert: string | null;
  explanation: string | null;
  report?: MonitorAuditReport;
  checkpoint_a?: CheckpointDict;
  checkpoint_b?: CheckpointDict;
}

export interface RedTeamNaiveVerdict {
  detected: boolean;
  verdict?: string;
  explanation?: string;
  [key: string]: unknown;
}

export interface RedTeamAttackResponse {
  attack_type: AttackType;
  description: string;
  sakshi_verdict: RedTeamSakshiVerdict;
  naive_verdict: RedTeamNaiveVerdict;
  tamper_trace: TamperTrace | null;
  can_restore: boolean;
}

export interface RedTeamRestoreResponse {
  status: string;
  message: string;
  seeded: {
    mh_records: number;
    ka_records: number;
    mh_log_size: number;
    ka_log_size: number;
  };
  health: HealthResponse;
}

export interface FuzzResponse {
  engine: string;
  attack_classes: number;
  attack_trials: number;
  attack_detected: number;
  missed: number;
  honest_trials: number;
  false_alarms: number;
  naive_baseline_pct: number;
  per_class: Record<string, [number, number]>;
  seconds: number;
}

export interface BenchmarkResponse {
  records: number;
  build_total_s: number;
  sign_checkpoint_ms: number;
  proof_gen_avg_ms: number;
  verify_avg_ms: number;
  verify_p99_ms: number;
  verify_max_ms: number;
  proof_hashes: number;
  proof_bytes: number;
  consistency_hashes: number;
  consistency_verify_ms: number;
  checkpoint_bytes: number;
  qr_payload_chars: number;
  target_ms: number;
  passed_under_2s: boolean;
}

export async function createDisclosure(
  recordId: string,
  revealKeys: string[],
  opts?: { dept?: string; version?: number; holderToken?: string }
): Promise<DisclosureResponse> {
  return request<DisclosureResponse>(
    "/api/record/disclosure",
    {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify({
        reveal_keys: revealKeys,
        dept: opts?.dept,
        version: opts?.version,
        holder_token: opts?.holderToken,
      }),
    },
    {
      record_id: recordId,
      dept: opts?.dept,
      h: opts?.holderToken,
    }
  );
}

export async function verifyDisclosure(
  bundle: DisclosureBundle,
  expectedRecordCommit: string
): Promise<VerifyDisclosureResponse> {
  return request<VerifyDisclosureResponse>("/api/records/verify-disclosure", {
    method: "POST",
    body: JSON.stringify({
      bundle,
      expected_record_commit: expectedRecordCommit,
    }),
  });
}

export async function gossipCompare(
  qrA: string,
  qrB: string,
  fetchConsistency: boolean = true
): Promise<GossipCompareResponse> {
  return request<GossipCompareResponse>("/api/gossip/compare", {
    method: "POST",
    body: JSON.stringify({
      qr_a: qrA,
      qr_b: qrB,
      fetch_consistency: fetchConsistency,
    }),
  });
}

export async function runRedTeamAttack(
  attackType: AttackType,
  targetRecordId?: string
): Promise<RedTeamAttackResponse> {
  const needsAdmin = attackType !== "split_view_fork";
  return request<RedTeamAttackResponse>(
    "/api/redteam/attack",
    {
      method: "POST",
      body: JSON.stringify({
        attack_type: attackType,
        target_record_id: targetRecordId,
      }),
    },
    undefined,
    needsAdmin
  );
}

export async function restoreRedTeamState(): Promise<RedTeamRestoreResponse> {
  return request<RedTeamRestoreResponse>("/api/redteam/restore", {
    method: "POST",
  }, undefined, true);
}

export async function runRedTeamFuzz(
  trials: number = 100,
  honestTrials: number = 40
): Promise<FuzzResponse> {
  return request<FuzzResponse>("/api/redteam/fuzz", {
    method: "POST",
    body: JSON.stringify({
      trials,
      honest_trials: honestTrials,
    }),
  });
}

export async function runBenchmark(
  records: number = 100000,
  probes: number = 500
): Promise<BenchmarkResponse> {
  return request<BenchmarkResponse>("/api/benchmark/run", {
    method: "POST",
    body: JSON.stringify({
      records,
      probes,
    }),
  });
}

export function getQrPngUrl(payload: string): string {
  const url = new URL("/api/qr", API_BASE_URL);
  url.searchParams.set("payload", payload);
  return url.toString();
}

// ---------------------------------------------------------------------------
// Independent External Watchdog Node (Optional Separate Deployment)
// ---------------------------------------------------------------------------
export const WATCHDOG_BASE_URL = (
  process.env.NEXT_PUBLIC_WATCHDOG_URL?.trim() || ""
).replace(/\/+$/, "");

export interface WatchdogVerifiedCheckpoint {
  origin: string;
  key_id: string;
  size: number;
  root_hex: string;
  ts: number;
  sig_hex: string;
  public_key_hex: string;
  verified_at: number;
}

export interface WatchdogAlert {
  origin: string;
  alert: string;
  detail: string;
  detected_at: number;
  [key: string]: unknown;
}

export interface WatchdogHealthResponse {
  status: string;
  current_status?: "HEALTHY" | "ALERT" | string;
  mode: string;
  target_url: string;
  pinned_mode: "env_pinned" | "tofu_pinned" | string;
  auto_poll_enabled?: boolean;
  poll_interval_seconds?: number;
  last_check_at: number | null;
  active_alert_count?: number;
  alert_count: number;
}

export interface WatchdogStatusResponse {
  status: "HEALTHY" | "ALERT" | string;
  current_status?: "HEALTHY" | "ALERT" | string;
  mode: string;
  target_url: string;
  pinned_mode: "env_pinned" | "tofu_pinned" | string;
  auto_poll_enabled?: boolean;
  poll_interval_seconds?: number;
  origins: string[];
  pinned_keys: Record<string, { public_key_hex: string; key_id: string; source: string; pinned_at: number }>;
  verified_checkpoints: Record<string, WatchdogVerifiedCheckpoint>;
  active_alerts?: WatchdogAlert[];
  active_alert_count?: number;
  alerts: WatchdogAlert[];
  alert_history?: WatchdogAlert[];
  alert_count: number;
  last_check_at: number | null;
}

export interface WatchdogPollResponse {
  ok: boolean;
  status: "HEALTHY" | "ALERT" | string;
  current_status?: "HEALTHY" | "ALERT" | string;
  mode: string;
  pinned_mode: "env_pinned" | "tofu_pinned" | string;
  auto_poll_enabled?: boolean;
  poll_interval_seconds?: number;
  results: Array<{
    origin: string;
    ok: boolean;
    alert: string | null;
    detail: string;
    size?: number;
    root_hex?: string;
    checked_at: number;
  }>;
  active_alerts?: WatchdogAlert[];
  active_alert_count?: number;
  alerts: WatchdogAlert[];
  alert_history?: WatchdogAlert[];
  alert_count: number;
  verified_checkpoints: Record<string, WatchdogVerifiedCheckpoint>;
  last_check_at: number | null;
}

async function watchdogRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (!WATCHDOG_BASE_URL) {
    throw new ApiError("NEXT_PUBLIC_WATCHDOG_URL is not configured", 0, "Not configured", false);
  }
  const url = new URL(path, WATCHDOG_BASE_URL);
  const res = await fetch(url.toString(), { ...options, cache: "no-store" });
  if (!res.ok) {
    throw new ApiError(`Watchdog request failed (${res.status})`, res.status);
  }
  return (await res.json()) as T;
}

export async function getWatchdogHealth(): Promise<WatchdogHealthResponse> {
  return watchdogRequest<WatchdogHealthResponse>("/api/watchdog/health");
}

export async function getWatchdogStatus(): Promise<WatchdogStatusResponse> {
  return watchdogRequest<WatchdogStatusResponse>("/api/watchdog/status");
}

export async function pollWatchdog(origin?: string): Promise<WatchdogPollResponse> {
  const qs = origin ? `?origin=${encodeURIComponent(origin)}` : "";
  return watchdogRequest<WatchdogPollResponse>(`/api/watchdog/poll${qs}`, {
    method: "POST",
  });
}
