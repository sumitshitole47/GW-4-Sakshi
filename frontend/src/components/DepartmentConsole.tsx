"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  EyeOff,
  FileEdit,
  FilePlus2,
  Flame,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Plus,
  Printer,
  RefreshCw,
  RotateCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import {
  type GeoEvidenceInput,
  type KeyRecordPublic,
  type OfficerProfile,
  type RecordProofResponse,
  type RecordSummary,
  OFFICER_SESSION_CLEARED_EVENT,
  correctRecord,
  getCurrentOfficer,
  getFriendlyErrorMessage,
  getKeys,
  getRecordProof,
  getRecords,
  getStoredOfficerSession,
  issueRecord,
  logoutOfficer,
  revokeKey,
  revokeRecord,
  rotateKey,
  shredRecord,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { buildVerifyQrUrl } from "@/lib/qr-link";
import { OfficerLoginGate } from "./OfficerLoginGate";
import { PrintableCertificate } from "./PrintableCertificate";
import { GeoPhotoCapture } from "./GeoPhotoCapture";
import { MagneticButton } from "./motion/MagneticButton";
import { SpotlightBentoCard } from "./motion/SpotlightBentoCard";

export interface DepartmentConsoleProps {
  onVerifyRecord?: (recordId: string, dept: string) => void;
  onDataChanged?: () => void;
}

type ConsoleSubView = "issue" | "records" | "keys";

const MH_ORIGIN = "sakshi.in/mh-revenue";
const DEPARTMENTS = ["REV-LAND", "MUN-CERT", "RTI-REPLY", "TENDER-PWD"] as const;
type Department = (typeof DEPARTMENTS)[number];

interface KeyValueRow {
  id: string;
  key: string;
  value: string;
}

interface ToastMessage {
  id: number;
  kind: "success" | "error";
  title: string;
  detail?: string;
  jumpToRecord?: { recordId: string; dept: string };
}

type KeyStatus = "ACTIVE" | "RETIRED" | "REVOKED";

const DEPT_BADGE_CLASSES: Record<string, string> = {
  "REV-LAND": "bg-[#0B2E22]/8 text-[#0B2E22] border-[#0B2E22]/15",
  "MUN-CERT": "bg-[#14C8FF]/12 text-[#0B2E22] border-[#14C8FF]/30",
  "RTI-REPLY": "bg-[#E1FF04]/45 text-[#0B2E22] border-[#0B2E22]/15",
  "TENDER-PWD": "bg-amber-100 text-amber-900 border-amber-300/70",
};

const DEPT_LABEL_KEYS: Record<Department, string> = {
  "REV-LAND": "console.deptLandLabel",
  "MUN-CERT": "console.deptMunLabel",
  "RTI-REPLY": "console.deptRtiLabel",
  "TENDER-PWD": "console.deptTenderLabel",
};

const DEPT_SHORT_KEYS: Record<string, string> = {
  "REV-LAND": "dept.REV-LAND",
  "MUN-CERT": "dept.MUN-CERT",
  "RTI-REPLY": "dept.RTI-REPLY",
  "TENDER-PWD": "dept.TENDER-PWD",
  "PWD-TENDER": "dept.PWD-TENDER",
};

const STATUS_KEYS: Record<string, string> = {
  ISSUED: "status.ISSUED",
  CORRECTED: "status.CORRECTED",
  REVOKED: "status.REVOKED",
  SHREDDED: "status.SHREDDED",
};

const KEY_STATUS_KEYS: Record<KeyStatus, string> = {
  ACTIVE: "console.keyStatusActive",
  RETIRED: "console.keyStatusRetired",
  REVOKED: "console.keyStatusRevoked",
};

let rowCounter = 1;
function makeRow(key = "", value = ""): KeyValueRow {
  return { id: `kv-${rowCounter++}`, key, value };
}

function makeUniqueSuffix(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function buildSampleRecord(dept: Department): {
  recordId: string;
  rows: KeyValueRow[];
} {
  const suffix = makeUniqueSuffix();
  switch (dept) {
    case "REV-LAND":
      return {
        recordId: `7-12/PUNE/2026/${suffix}`,
        rows: [
          makeRow("owner_name", "Aarav Deshmukh (Synthetic)"),
          makeRow("survey_no", `142/${Math.floor(1 + Math.random() * 9)}A`),
          makeRow("village", "Kothrud"),
          makeRow("taluka", "Haveli, Pune"),
          makeRow("area_hectares", "1.45"),
          makeRow("assessment_inr", "420"),
        ],
      };
    case "MUN-CERT":
      return {
        recordId: `MUN/PMC/2026/${suffix}`,
        rows: [
          makeRow("applicant_name", "Meera Kulkarni (Synthetic)"),
          makeRow("certificate_type", "Domicile & Residence"),
          makeRow("ward", "Ward 12 - Shivajinagar"),
          makeRow("municipality", "Pune Municipal Corporation"),
          makeRow("dob", "1996-04-18"),
          makeRow("registrar_office", "PMC Zone 3"),
        ],
      };
    case "RTI-REPLY":
      return {
        recordId: `RTI/MH/2026/${suffix}`,
        rows: [
          makeRow("applicant_name", "Rohan Patil (Synthetic)"),
          makeRow("pio_office", "Urban Development Dept, Mantralaya"),
          makeRow("subject", "Streetlight Maintenance Audit FY 2025-26"),
          makeRow("reference_no", `UDD/RTI/2026/${suffix}`),
          makeRow("reply_summary", "All 14 ward maintenance logs enclosed"),
          makeRow("fee_paid_inr", "10"),
        ],
      };
    case "TENDER-PWD":
      return {
        recordId: `PWD/TND/2026/${suffix}`,
        rows: [
          makeRow("contractor_name", "Sahyadri Infra Works (Synthetic)"),
          makeRow("work_description", "Resurfacing State Highway SH-54 Km 12-18"),
          makeRow("tender_value_inr", "48500000"),
          makeRow("division", "PWD Pune Central Division"),
          makeRow("completion_months", "9"),
          makeRow("award_date", "2026-03-14"),
        ],
      };
  }
}

function rowsToFields(rows: KeyValueRow[]): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const row of rows) {
    const k = row.key.trim();
    if (!k) continue;
    fields[k] = row.value.trim();
  }
  return fields;
}

function truncateHex(hex: string, head = 10, tail = 8): string {
  if (!hex || hex.length <= head + tail + 3) return hex;
  return `${hex.slice(0, head)}…${hex.slice(-tail)}`;
}

function formatEpoch(ts: number | null | undefined): string {
  if (!ts) return "—";
  const ms = ts > 1_000_000_000_000 ? ts : ts * 1000;
  try {
    return new Date(ms).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(ts);
  }
}

function getKeyStatus(key: KeyRecordPublic): KeyStatus {
  if (key.is_active) return "ACTIVE";
  if (key.revoked_at !== null) return "REVOKED";
  return "RETIRED";
}

function suggestNextKeyId(entity: string, existingKeys: KeyRecordPublic[]): string {
  const normalized = entity.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const count = existingKeys.filter((k) => k.entity === entity).length;
  return `${normalized}-k${count + 1}`;
}

export function DepartmentConsole({
  onVerifyRecord,
  onDataChanged,
}: DepartmentConsoleProps) {
  const { t } = useI18n();

  // Simulated Parichay / DSC officer session
  const [officer, setOfficer] = useState<OfficerProfile | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);

  const [subView, setSubView] = useState<ConsoleSubView>("issue");
  const [records, setRecords] = useState<RecordSummary[]>([]);
  const [keys, setKeys] = useState<KeyRecordPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  // Newly issued / corrected certificate banner & modal
  const [issuedCertBanner, setIssuedCertBanner] = useState<{
    recordId: string;
    dept: string;
    version: number;
    checkpointQr: string;
    holderToken?: string | null;
    officerName?: string;
    officeName?: string;
  } | null>(null);
  const [certModalOpen, setCertModalOpen] = useState(false);
  const [certModalProof, setCertModalProof] = useState<RecordProofResponse | null>(null);
  const [certModalHolderToken, setCertModalHolderToken] = useState<string | null>(null);
  const [certLoading, setCertLoading] = useState(false);

  // Issue New Record form state
  const [issueDept, setIssueDept] = useState<Department>("REV-LAND");
  const [issueRecordId, setIssueRecordId] = useState("");
  const [issueRows, setIssueRows] = useState<KeyValueRow[]>([
    makeRow("owner_name", ""),
    makeRow("survey_no", ""),
  ]);
  const [issuing, setIssuing] = useState(false);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [issueGeoEvidence, setIssueGeoEvidence] = useState<GeoEvidenceInput | null>(null);

  // Record table filters
  const [searchQuery, setSearchQuery] = useState("");
  const [deptFilter, setDeptFilter] = useState<string>("ALL");

  // Modals
  const [correctTarget, setCorrectTarget] = useState<RecordSummary | null>(null);
  const [correctRows, setCorrectRows] = useState<KeyValueRow[]>([]);
  const [correctGeoEvidence, setCorrectGeoEvidence] = useState<GeoEvidenceInput | null>(null);
  const [correctLoading, setCorrectLoading] = useState(false);
  const [correctSubmitting, setCorrectSubmitting] = useState(false);
  const [correctError, setCorrectError] = useState<string | null>(null);

  const [revokeTarget, setRevokeTarget] = useState<RecordSummary | null>(null);
  const [revokeReasonText, setRevokeReasonText] = useState("");
  const [revokingRecord, setRevokingRecord] = useState(false);
  const [revokeRecordError, setRevokeRecordError] = useState<string | null>(null);

  const [shredTarget, setShredTarget] = useState<RecordSummary | null>(null);
  const [shredding, setShredding] = useState(false);
  const [shredError, setShredError] = useState<string | null>(null);

  const [rotateTarget, setRotateTarget] = useState<KeyRecordPublic | null>(null);
  const [newKeyId, setNewKeyId] = useState("");
  const [rotateRevokeOld, setRotateRevokeOld] = useState(false);
  const [rotateReason, setRotateReason] = useState("");
  const [rotatingKey, setRotatingKey] = useState(false);
  const [rotateKeyError, setRotateKeyError] = useState<string | null>(null);

  const [revokeKeyTarget, setRevokeKeyTarget] = useState<KeyRecordPublic | null>(null);
  const [revokeKeyReason, setRevokeKeyReason] = useState("");
  const [revokingKey, setRevokingKey] = useState(false);
  const [revokeKeyError, setRevokeKeyError] = useState<string | null>(null);

  const showToast = useCallback((next: Omit<ToastMessage, "id">) => {
    setToast({ ...next, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast((prev) => (prev?.id === toast.id ? null : prev));
    }, 6500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (correctTarget && !correctSubmitting) setCorrectTarget(null);
      if (revokeTarget && !revokingRecord) setRevokeTarget(null);
      if (shredTarget && !shredding) setShredTarget(null);
      if (rotateTarget && !rotatingKey) setRotateTarget(null);
      if (revokeKeyTarget && !revokingKey) setRevokeKeyTarget(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    correctTarget,
    correctSubmitting,
    revokeTarget,
    revokingRecord,
    shredTarget,
    shredding,
    rotateTarget,
    rotatingKey,
    revokeKeyTarget,
    revokingKey,
  ]);

  useEffect(() => {
    let cancelled = false;
    const onCleared = () => {
      setOfficer(null);
      setSessionExpired(true);
    };
    window.addEventListener(OFFICER_SESSION_CLEARED_EVENT, onCleared);

    const stored = getStoredOfficerSession();
    if (!stored) {
      void Promise.resolve().then(() => {
        if (!cancelled) setSessionChecked(true);
      });
    } else {
      getCurrentOfficer()
        .then((verified) => {
          if (cancelled) return;
          setOfficer(verified);
          setSessionExpired(false);
          setIssueDept((prev) =>
            verified.allowed_depts.includes(prev)
              ? prev
              : ((verified.allowed_depts[0] as Department) ?? "REV-LAND")
          );
        })
        .catch(() => {
          if (cancelled) return;
          logoutOfficer(false);
          setOfficer(null);
        })
        .finally(() => {
          if (!cancelled) setSessionChecked(true);
        });
    }

    return () => {
      cancelled = true;
      window.removeEventListener(OFFICER_SESSION_CLEARED_EVENT, onCleared);
    };
  }, []);

  const handleAuthenticated = useCallback((nextOfficer: OfficerProfile) => {
    setOfficer(nextOfficer);
    setSessionExpired(false);
    setIssueError(null);
    const defaultDept = (nextOfficer.allowed_depts[0] as Department) ?? "REV-LAND";
    setIssueDept((prev) =>
      nextOfficer.allowed_depts.includes(prev) ? prev : defaultDept
    );
    setSubView("issue");
  }, []);

  const handleSignOut = useCallback(() => {
    logoutOfficer(false);
    setOfficer(null);
    setSessionExpired(false);
    setCorrectTarget(null);
    setRevokeTarget(null);
    setShredTarget(null);
    setRotateTarget(null);
    setRevokeKeyTarget(null);
  }, []);

  const availableIssueDepts = useMemo<Department[]>(() => {
    if (!officer) return [...DEPARTMENTS];
    const allowed = DEPARTMENTS.filter((d) => officer.allowed_depts.includes(d));
    return allowed.length > 0 ? allowed : [...DEPARTMENTS];
  }, [officer]);

  const canModifyDept = useCallback(
    (dept: string): boolean => {
      if (!officer) return false;
      return officer.allowed_depts.includes(dept);
    },
    [officer]
  );

  const fetchAll = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    setLoadError(null);
    try {
      const [recRes, keyRes] = await Promise.all([getRecords(), getKeys()]);
      setRecords(recRes.records ?? []);
      setKeys(keyRes.keys ?? []);
    } catch (err) {
      setLoadError(getFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getRecords(), getKeys()])
      .then(([recRes, keyRes]) => {
        if (cancelled) return;
        setRecords(recRes.records ?? []);
        setKeys(keyRes.keys ?? []);
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(getFriendlyErrorMessage(err));
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
        setRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const { mhRecords, peerRecordCount } = useMemo(() => {
    const mh: RecordSummary[] = [];
    let peer = 0;
    for (const r of records) {
      if (r.origin === MH_ORIGIN) mh.push(r);
      else peer += 1;
    }
    return { mhRecords: mh, peerRecordCount: peer };
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mhRecords.filter((rec) => {
      if (deptFilter !== "ALL" && rec.dept !== deptFilter) return false;
      if (!q) return true;
      return (
        rec.record_id.toLowerCase().includes(q) ||
        rec.dept.toLowerCase().includes(q) ||
        rec.status.toLowerCase().includes(q) ||
        rec.issuer_kid.toLowerCase().includes(q)
      );
    });
  }, [mhRecords, deptFilter, searchQuery]);

  const { logKeys, deptKeys } = useMemo(() => {
    const log: KeyRecordPublic[] = [];
    const dept: KeyRecordPublic[] = [];
    for (const k of keys) {
      if (k.entity.startsWith("LOG:")) log.push(k);
      else dept.push(k);
    }
    return { logKeys: log, deptKeys: dept };
  }, [keys]);

  const activeIssuerKidForDept = useMemo(() => {
    const match = deptKeys.find((k) => k.entity === issueDept && k.is_active);
    return match?.key_id ?? `mh-${issueDept.toLowerCase()}-key-1`;
  }, [deptKeys, issueDept]);

  const previewFields = useMemo(() => rowsToFields(issueRows), [issueRows]);

  const publicPreviewJson = useMemo(() => {
    const fieldCount = Object.keys(previewFields).length;
    const base: Record<string, unknown> = {
      dept: issueDept,
      rid: issueRecordId.trim() || "7-12/PUNE/2026/9001",
      v: 1,
      status: "ISSUED",
      commit:
        fieldCount > 0
          ? `<sha256 salted hash of ${fieldCount + (issueGeoEvidence ? 2 : 0)} field${fieldCount + (issueGeoEvidence ? 2 : 0) === 1 ? "" : "s"}>`
          : "<sha256 salted commitment>",
      prev: "",
      at: "<unix timestamp>",
      kid: activeIssuerKidForDept,
      isig: "<ed25519 signature hex>",
    };
    if (issueGeoEvidence) {
      base.evidence_photo_sha256 = `${issueGeoEvidence.sha256_hex.slice(0, 16)}…${issueGeoEvidence.sha256_hex.slice(-8)}`;
      base.evidence_geo = `${issueGeoEvidence.lat.toFixed(4)}, ${issueGeoEvidence.lng.toFixed(4)} (${issueGeoEvidence.location_label})`;
    }
    return base;
  }, [issueDept, issueRecordId, previewFields, activeIssuerKidForDept, issueGeoEvidence]);

  const issuePhotoSizeKb = useMemo(() => {
    if (!issueGeoEvidence) return null;
    const comma = issueGeoEvidence.image_data_url.indexOf(",");
    const b64 = comma >= 0 ? issueGeoEvidence.image_data_url.slice(comma + 1) : issueGeoEvidence.image_data_url;
    return ((b64.length * 3) / 4 / 1024).toFixed(1);
  }, [issueGeoEvidence]);

  const stats = useMemo(() => {
    const activeKeys = keys.filter((k) => k.is_active).length;
    return { total: mhRecords.length, activeKeys };
  }, [mhRecords, keys]);

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKeyId(id);
      window.setTimeout(() => {
        setCopiedKeyId((prev) => (prev === id ? null : prev));
      }, 1600);
    } catch {
      // clipboard unavailable
    }
  };

  const handleFillSample = () => {
    const sample = buildSampleRecord(issueDept);
    setIssueRecordId(sample.recordId);
    setIssueRows(sample.rows);
    setIssueError(null);
  };

  const handleIssueSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIssueError(null);

    const rid = issueRecordId.trim();
    if (!rid) {
      setIssueError(t("console.errRidRequired"));
      return;
    }
    const fields = rowsToFields(issueRows);
    if (Object.keys(fields).length === 0) {
      setIssueError(t("console.errFieldRequired"));
      return;
    }

    setIssuing(true);
    try {
      const res = await issueRecord({
        dept: issueDept,
        record_id: rid,
        fields,
        geo_evidence: issueGeoEvidence,
      });
      showToast({
        kind: "success",
        title: t("console.toastIssued", { id: res.record_id, version: res.version }),
        detail: t("console.toastIssuedDetail", { kid: res.issuer_kid, index: res.leaf_index }),
        jumpToRecord: { recordId: res.record_id, dept: res.dept },
      });
      setIssuedCertBanner({
        recordId: res.record_id,
        dept: res.dept,
        version: res.version,
        checkpointQr: res.checkpoint.qr_payload,
        holderToken: res.holder_token ?? null,
        officerName: res.issuer_authority?.officer_name ?? officer?.name,
        officeName: res.issuer_authority?.office_name ?? officer?.office_name,
      });
      setIssueRecordId("");
      setIssueRows([makeRow("", "")]);
      setIssueGeoEvidence(null);
      await fetchAll(false);
      onDataChanged?.();
    } catch (err) {
      const msg = getFriendlyErrorMessage(err);
      setIssueError(msg);
      showToast({ kind: "error", title: t("console.toastIssueFailed"), detail: msg });
    } finally {
      setIssuing(false);
    }
  };

  const openCorrectModal = async (rec: RecordSummary) => {
    setCorrectTarget(rec);
    setCorrectError(null);
    setCorrectGeoEvidence(null);
    setCorrectRows([makeRow("", "")]);
    setCorrectLoading(true);
    try {
      const proof = await getRecordProof(rec.record_id, {
        dept: rec.dept,
        version: rec.latest_version,
      });
      if (proof.fields && Object.keys(proof.fields).length > 0) {
        const filtered = Object.entries(proof.fields).filter(
          ([k]) => k !== "evidence_photo_sha256" && k !== "evidence_geo"
        );
        setCorrectRows(
          filtered.length > 0
            ? filtered.map(([k, v]) => makeRow(k, v))
            : [makeRow("", "")]
        );
      } else {
        setCorrectRows([makeRow("", "")]);
      }
    } catch (err) {
      setCorrectError(
        `Could not pre-load previous fields: ${getFriendlyErrorMessage(err)}`
      );
    } finally {
      setCorrectLoading(false);
    }
  };

  const handleCorrectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctTarget) return;
    setCorrectError(null);
    const fields = rowsToFields(correctRows);
    if (Object.keys(fields).length === 0) {
      setCorrectError(t("console.errFieldRequired"));
      return;
    }

    setCorrectSubmitting(true);
    try {
      const res = await correctRecord(
        correctTarget.record_id,
        { fields, dept: correctTarget.dept, geo_evidence: correctGeoEvidence },
        correctTarget.dept
      );
      showToast({
        kind: "success",
        title: t("console.toastCorrected", { version: res.version, id: res.record_id }),
        detail: t("console.toastCorrectedDetail", { index: res.leaf_index }),
        jumpToRecord: { recordId: res.record_id, dept: res.dept },
      });
      setIssuedCertBanner({
        recordId: res.record_id,
        dept: res.dept,
        version: res.version,
        checkpointQr: res.checkpoint.qr_payload,
        holderToken: res.holder_token ?? null,
        officerName: res.issuer_authority?.officer_name ?? officer?.name,
        officeName: res.issuer_authority?.office_name ?? officer?.office_name,
      });
      setCorrectTarget(null);
      await fetchAll(false);
      onDataChanged?.();
    } catch (err) {
      setCorrectError(getFriendlyErrorMessage(err));
    } finally {
      setCorrectSubmitting(false);
    }
  };

  const handleOpenIssuedCertificate = async (
    recordId: string,
    dept: string,
    version: number,
    holderToken?: string | null
  ) => {
    setCertLoading(true);
    try {
      const p = await getRecordProof(recordId, {
        dept,
        version,
        holderToken: holderToken || undefined,
      });
      setCertModalProof(p);
      setCertModalHolderToken(holderToken ?? null);
      setCertModalOpen(true);
    } catch (err) {
      showToast({
        kind: "error",
        title: "Could not load official certificate",
        detail: getFriendlyErrorMessage(err),
      });
    } finally {
      setCertLoading(false);
    }
  };

  const handleRevokeRecordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeTarget) return;
    setRevokeRecordError(null);
    setRevokingRecord(true);
    try {
      const res = await revokeRecord(
        revokeTarget.record_id,
        {
          reason: revokeReasonText.trim() || "Revoked by department officer",
          dept: revokeTarget.dept,
        },
        revokeTarget.dept
      );
      showToast({
        kind: "success",
        title: t("console.toastRevoked", { id: res.record_id }),
        detail: t("console.toastRevokedDetail", { version: res.version, index: res.leaf_index }),
        jumpToRecord: { recordId: res.record_id, dept: res.dept },
      });
      setRevokeTarget(null);
      setRevokeReasonText("");
      await fetchAll(false);
      onDataChanged?.();
    } catch (err) {
      setRevokeRecordError(getFriendlyErrorMessage(err));
    } finally {
      setRevokingRecord(false);
    }
  };

  const handleShredSubmit = async () => {
    if (!shredTarget) return;
    setShredError(null);
    setShredding(true);
    try {
      const res = await shredRecord(
        shredTarget.record_id,
        { dept: shredTarget.dept },
        shredTarget.dept
      );
      showToast({
        kind: "success",
        title: t("console.toastShredded", { id: res.record_id }),
        detail: t("console.toastShreddedDetail", { count: res.shredded_versions }),
        jumpToRecord: { recordId: res.record_id, dept: res.dept },
      });
      setShredTarget(null);
      await fetchAll(false);
      onDataChanged?.();
    } catch (err) {
      setShredError(getFriendlyErrorMessage(err));
    } finally {
      setShredding(false);
    }
  };

  const openRotateKeyModal = (key: KeyRecordPublic) => {
    setRotateTarget(key);
    setNewKeyId(suggestNextKeyId(key.entity, keys));
    setRotateRevokeOld(false);
    setRotateReason("Scheduled key rotation");
    setRotateKeyError(null);
  };

  const handleRotateKeySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rotateTarget) return;
    const trimmedNewId = newKeyId.trim();
    if (!trimmedNewId) {
      setRotateKeyError(t("console.errNewKeyRequired"));
      return;
    }

    setRotateKeyError(null);
    setRotatingKey(true);
    try {
      const res = await rotateKey({
        dept: rotateTarget.entity,
        new_key_id: trimmedNewId,
        revoke_old: rotateRevokeOld,
        reason: rotateReason.trim() || undefined,
      });
      setKeys(res.keys ?? []);
      showToast({
        kind: "success",
        title: t("console.toastKeyRotated", { entity: res.entity }),
        detail: t("console.toastKeyRotatedDetail", { kid: res.new_key.key_id }),
      });
      setRotateTarget(null);
      onDataChanged?.();
    } catch (err) {
      setRotateKeyError(getFriendlyErrorMessage(err));
    } finally {
      setRotatingKey(false);
    }
  };

  const openRevokeKeyModal = (key: KeyRecordPublic) => {
    setRevokeKeyTarget(key);
    setRevokeKeyReason("Suspected private key compromise");
    setRevokeKeyError(null);
  };

  const handleRevokeKeySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeKeyTarget) return;
    setRevokeKeyError(null);
    setRevokingKey(true);
    try {
      const res = await revokeKey({
        dept: revokeKeyTarget.entity,
        key_id: revokeKeyTarget.key_id,
        reason: revokeKeyReason.trim() || "Compromised key revoked",
      });
      setKeys(res.keys ?? []);
      showToast({
        kind: "success",
        title: t("console.toastKeyRevoked", { kid: res.revoked_key.key_id }),
        detail: res.note || res.entity,
      });
      setRevokeKeyTarget(null);
      onDataChanged?.();
    } catch (err) {
      setRevokeKeyError(getFriendlyErrorMessage(err));
    } finally {
      setRevokingKey(false);
    }
  };

  const renderKeyCard = (key: KeyRecordPublic, isLogKey: boolean) => {
    const status = getKeyStatus(key);
    const isAdmin = officer?.role === "CHIEF_ADMIN";
    const hasKeyAccess = isLogKey ? isAdmin : canModifyDept(key.entity);
    const scopeHint = isLogKey
      ? t("auth.requiresAdmin")
      : t("auth.requiresScope", { dept: key.entity });
    const statusStyle =
      status === "ACTIVE"
        ? "bg-[#E1FF04] text-[#0B2E22]"
        : status === "REVOKED"
          ? "bg-[#FF3B30] text-white"
          : "bg-[#0B2E22]/10 text-[#0B2E22]";

    return (
      <div
        key={`${key.entity}-${key.key_id}`}
        className="flex flex-col justify-between gap-3 rounded-[28px] border border-[#0B2E22]/10 bg-white p-5 shadow-[0_14px_34px_-24px_rgba(11,46,34,0.16)] transition hover:border-[#0B2E22]/25"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-extrabold text-[#0B2E22]">
                {key.key_id}
              </span>
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-mono text-[10px] font-extrabold tracking-wide ${statusStyle}`}
              >
                {t(KEY_STATUS_KEYS[status])}
              </span>
            </div>
            <p className="mt-0.5 text-xs font-semibold text-[#0B2E22]/55">
              {key.entity}
            </p>
          </div>

          {hasKeyAccess && !isLogKey ? (
            <div className="flex items-center gap-1.5">
              {status === "ACTIVE" && (
                <button
                  type="button"
                  onClick={() => openRotateKeyModal(key)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#0B2E22]/15 bg-[#F1F2EE] px-3 py-1.5 text-xs font-bold text-[#0B2E22] transition hover:bg-[#0B2E22] hover:text-[#E1FF04]"
                >
                  <RotateCw className="h-3 w-3" />
                  {t("console.rotateKey")}
                </button>
              )}
              {status !== "REVOKED" && (
                <button
                  type="button"
                  onClick={() => openRevokeKeyModal(key)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#FF3B30]/35 bg-[#FFF5F5] px-3 py-1.5 text-xs font-bold text-[#FF3B30] transition hover:bg-[#FF3B30] hover:text-white"
                >
                  <ShieldAlert className="h-3 w-3" />
                  {t("console.revokeKey")}
                </button>
              )}
            </div>
          ) : (
            <span
              title={scopeHint}
              className="inline-flex items-center gap-1 rounded-full border border-[#0B2E22]/12 bg-[#FAF9F6] px-2.5 py-1 text-[10px] font-bold text-[#0B2E22]/60"
            >
              <Lock className="h-3 w-3 shrink-0" />
              {scopeHint}
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 rounded-full border border-[#0B2E22]/10 bg-[#FAF9F6] px-3.5 py-2">
          <code
            className="truncate font-mono text-[11px] font-semibold text-[#0B2E22]/80"
            title={key.public_key_hex}
          >
            {truncateHex(key.public_key_hex, 14, 12)}
          </code>
          <button
            type="button"
            onClick={() =>
              void handleCopy(`${key.entity}-${key.key_id}`, key.public_key_hex)
            }
            className="shrink-0 cursor-pointer rounded-full p-1 text-[#0B2E22]/55 hover:bg-white hover:text-[#0B2E22]"
            title={t("common.copy")}
          >
            {copiedKeyId === `${key.entity}-${key.key_id}` ? (
              <Check className="h-3.5 w-3.5 text-[#15803D]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 text-[11px] font-medium text-[#0B2E22]/55">
          <span>
            {t("console.createdAt")}: {formatEpoch(key.created_at)}
          </span>
          {key.revoked_at !== null && (
            <span className="font-bold text-[#FF3B30]">
              {t("console.revokedAt")}: {formatEpoch(key.revoked_at)}
            </span>
          )}
        </div>

        {status === "REVOKED" && key.revocation_reason && (
          <div className="rounded-2xl border border-[#FF3B30]/25 bg-[#FFF5F5] px-3.5 py-2 text-xs text-[#B42318]">
            <span className="font-bold">{t("console.keyReason")}: </span>
            {key.revocation_reason}
          </div>
        )}
      </div>
    );
  };

  if (!sessionChecked) {
    return (
      <div className="flex h-full min-h-0 flex-1 items-center justify-center bg-[#F1F2EE] text-xs font-semibold text-[#0B2E22]/60">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        {t("common.loading")}
      </div>
    );
  }

  if (!officer) {
    return (
      <OfficerLoginGate
        onAuthenticated={handleAuthenticated}
        expiredNotice={sessionExpired}
      />
    );
  }

  const isChiefAdmin = officer.role === "CHIEF_ADMIN";

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[#F1F2EE]">
      {/* Active Officer Identity Bar (RBAC Scope + Bound Ed25519 Key) */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-white/10 bg-[#0B2E22] px-5 py-2.5 text-white">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#E1FF04] text-[#0B2E22]">
            <UserCheck className="h-3.5 w-3.5" />
          </div>
          <div className="leading-tight">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-white/60">
                {t("auth.activeSessionLabel")}:
              </span>
              <span className="text-xs font-extrabold text-white">{officer.name}</span>
              <span className="rounded-full bg-[#E1FF04] px-2 py-0.5 font-mono text-[9.5px] font-extrabold text-[#0B2E22]">
                {isChiefAdmin ? t("auth.roleAdmin") : t("auth.roleOfficer")}
              </span>
            </div>
            <p className="text-[10.5px] text-white/65">{officer.title}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {officer.allowed_depts.map((dept) => (
              <span
                key={dept}
                className="rounded-full border border-white/20 bg-white/10 px-2 py-0.5 font-mono text-[10px] font-bold text-[#E1FF04]"
              >
                {dept}
              </span>
            ))}
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-[#14C8FF]/35 bg-[#14C8FF]/12 px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#14C8FF]">
            <KeyRound className="h-3 w-3" />
            {t("auth.boundKeyLabel")}: {officer.bound_key_id}
          </span>
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-[#E1FF04] hover:text-[#0B2E22]"
          >
            <LogOut className="h-3 w-3" />
            {t("auth.signOutBtn")}
          </button>
        </div>
      </div>

      {/* Compact Top Bar with Framer Motion Sliding Pill Switcher */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#0B2E22]/8 bg-white px-5 py-3.5">
        <div>
          <h2 className="font-display text-base font-extrabold tracking-tight text-[#0B2E22]">
            {t("console.title")}
          </h2>
          <p className="font-mono text-[10.5px] font-medium text-[#0B2E22]/55">
            {t("console.nodeMeta", {
              origin: MH_ORIGIN,
              records: stats.total,
              keys: stats.activeKeys,
            })}
          </p>
        </div>

        <div
          role="tablist"
          aria-label={t("console.title")}
          className="inline-flex items-center rounded-full border border-[#0B2E22]/10 bg-[#F1F2EE] p-1"
        >
          {(
            [
              { id: "issue", label: t("console.tabIssue"), icon: FilePlus2 },
              {
                id: "records",
                label: t("console.tabRecordsCount", { count: stats.total }),
                icon: FileEdit,
              },
              {
                id: "keys",
                label: t("console.tabKeysCount", { count: keys.length }),
                icon: KeyRound,
              },
            ] as Array<{
              id: ConsoleSubView;
              label: string;
              icon: React.ComponentType<{ className?: string }>;
            }>
          ).map((item) => {
            const Icon = item.icon;
            const active = subView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubView(item.id)}
                className={`relative inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                  active
                    ? "text-[#E1FF04]"
                    : "text-[#0B2E22]/70 hover:text-[#0B2E22]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="consoleSubTab"
                    transition={{ type: "spring", stiffness: 430, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-[#0B2E22] shadow-sm"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void fetchAll(true)}
          disabled={refreshing}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#0B2E22]/15 bg-[#F1F2EE] px-3.5 py-1.5 text-xs font-bold text-[#0B2E22] transition hover:bg-[#0B2E22] hover:text-[#E1FF04] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          {t("common.refresh")}
        </button>
      </header>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-5">
        <AnimatePresence>
          {issuedCertBanner && (
            <motion.div
              key={`cert-banner-${issuedCertBanner.recordId}-v${issuedCertBanner.version}`}
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-400/50 bg-[#0B2E22] px-5 py-3.5 text-white shadow-md"
            >
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E1FF04] text-[#0B2E22]">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-extrabold text-[#E1FF04]">
                    {t("console.issuedCardTitle")} — {issuedCertBanner.recordId} (v{issuedCertBanner.version})
                  </div>
                  {(issuedCertBanner.officerName || issuedCertBanner.officeName) && (
                    <p className="mt-0.5 text-[11px] text-white/80">
                      {issuedCertBanner.officerName}
                      {issuedCertBanner.officeName ? ` · ${issuedCertBanner.officeName}` : ""}
                    </p>
                  )}
                  {issuedCertBanner.holderToken && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10.5px]">
                      <span className="font-mono text-[#14C8FF]">
                        Citizen QR Token (embedded in link/QR): {issuedCertBanner.holderToken}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy("issued-holder-token", issuedCertBanner.holderToken!)
                        }
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#E1FF04] hover:bg-white/25"
                      >
                        {copiedKeyId === "issued-holder-token" ? (
                          <>
                            <Check className="h-2.5 w-2.5" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-2.5 w-2.5" /> Copy token
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={certLoading}
                  onClick={() =>
                    void handleOpenIssuedCertificate(
                      issuedCertBanner.recordId,
                      issuedCertBanner.dept,
                      issuedCertBanner.version,
                      issuedCertBanner.holderToken
                    )
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#E1FF04] px-3.5 py-2 text-xs font-extrabold text-[#0B2E22] transition hover:bg-white disabled:opacity-60"
                >
                  {certLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Printer className="h-3.5 w-3.5" />
                  )}
                  {t("console.openCertQr")}
                </button>
                <a
                  href={buildVerifyQrUrl({
                    recordId: issuedCertBanner.recordId,
                    version: issuedCertBanner.version,
                    checkpointPayload: issuedCertBanner.checkpointQr,
                    holderToken: issuedCertBanner.holderToken ?? undefined,
                  })}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-white/20"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  {t("console.openVerifyLink")}
                </a>
                <button
                  type="button"
                  onClick={() => setIssuedCertBanner(null)}
                  className="cursor-pointer rounded-full p-1 text-white/60 hover:text-white"
                  aria-label={t("console.dismiss")}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              role="status"
              className={`mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 shadow-sm ${
                toast.kind === "success"
                  ? "border-[#E1FF04]/60 bg-[#0B2E22] text-white"
                  : "border-[#FF3B30]/40 bg-[#FFF5F5] text-[#B42318]"
              }`}
            >
              <div className="flex items-center gap-2.5">
                {toast.kind === "success" ? (
                  <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-[#E1FF04]" />
                ) : (
                  <XCircle className="h-4.5 w-4.5 shrink-0 text-[#FF3B30]" />
                )}
                <div>
                  <p className="text-xs font-extrabold">{toast.title}</p>
                  {toast.detail && (
                    <p className="text-[11px] opacity-85">{toast.detail}</p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {toast.jumpToRecord && onVerifyRecord && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = toast.jumpToRecord!;
                      setToast(null);
                      onVerifyRecord(target.recordId, target.dept);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#E1FF04] px-3.5 py-1.5 text-xs font-extrabold text-[#0B2E22] hover:bg-white"
                  >
                    {t("console.verifyThis")}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setToast(null)}
                  className="cursor-pointer rounded-full p-1 opacity-60 hover:opacity-100"
                  aria-label={t("console.dismiss")}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {loadError && (
          <div className="mb-4 flex items-center gap-3 rounded-2xl border border-[#FF3B30]/35 bg-[#FFF5F5] px-4 py-3 text-xs text-[#B42318]">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#FF3B30]" />
            <span className="flex-1 font-medium">{loadError}</span>
            <button
              type="button"
              onClick={() => void fetchAll(true)}
              className="cursor-pointer rounded-full border border-[#FF3B30]/30 bg-white px-3 py-1 font-bold text-[#FF3B30]"
            >
              {t("console.retry")}
            </button>
          </div>
        )}

        <AnimatePresence mode="wait">
          {/* SUB-VIEW 1: ISSUE NEW RECORD */}
          {subView === "issue" && (
            <motion.div
              key="sub-issue"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="grid grid-cols-1 gap-5 xl:grid-cols-12"
            >
              {/* Left: Elevated White Form Card */}
              <SpotlightBentoCard
                variant="light"
                spotlightTone="lime"
                className="xl:col-span-7"
                contentClassName="p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#0B2E22]/8 pb-4">
                  <div>
                    <h3 className="font-display text-base font-extrabold text-[#0B2E22]">
                      {t("console.issueTitle")}
                    </h3>
                    <p className="text-xs text-[#0B2E22]/60">
                      {t("console.issueSubtitle")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleFillSample}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#0B2E22]/15 bg-[#E1FF04] px-3.5 py-1.5 text-xs font-extrabold text-[#0B2E22] transition hover:bg-[#0B2E22] hover:text-[#E1FF04]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {t("console.fillSample")}
                  </button>
                </div>

                <form onSubmit={handleIssueSubmit} className="mt-5 space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="issue-dept"
                        className="mb-1.5 block text-xs font-extrabold text-[#0B2E22]"
                      >
                        {t("common.department")}
                      </label>
                      <select
                        id="issue-dept"
                        value={issueDept}
                        onChange={(e) => setIssueDept(e.target.value as Department)}
                        className="w-full rounded-2xl border border-[#0B2E22]/15 bg-[#FAF9F6] px-3.5 py-2.5 text-sm font-semibold text-[#0B2E22] focus:border-[#0B2E22] focus:bg-white focus:outline-none"
                      >
                        {availableIssueDepts.map((dept) => (
                          <option key={dept} value={dept}>
                            {t(DEPT_SHORT_KEYS[dept] ?? dept)} — {t(DEPT_LABEL_KEYS[dept])}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1 inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#0B2E22]/58">
                        <Lock className="h-3 w-3 shrink-0" />
                        {isChiefAdmin
                          ? t("auth.adminScopeNote")
                          : t("auth.scopedNote", {
                              depts: officer.allowed_depts.join(", "),
                            })}
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="issue-rid"
                        className="mb-1.5 block text-xs font-extrabold text-[#0B2E22]"
                      >
                        {t("common.recordId")}
                      </label>
                      <input
                        id="issue-rid"
                        type="text"
                        value={issueRecordId}
                        onChange={(e) => setIssueRecordId(e.target.value)}
                        placeholder={t("verifier.recordIdPlaceholder")}
                        className="w-full rounded-2xl border border-[#0B2E22]/15 bg-[#FAF9F6] px-3.5 py-2.5 font-mono text-sm font-semibold text-[#0B2E22] placeholder:text-[#0B2E22]/35 focus:border-[#0B2E22] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="rounded-[22px] border border-[#0B2E22]/10 bg-[#FAF9F6] p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-[#0B2E22]/65">
                        {t("console.deptFieldsTitle")}
                      </span>
                      <button
                        type="button"
                        onClick={() => setIssueRows((prev) => [...prev, makeRow("", "")])}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#0B2E22]/15 bg-white px-3 py-1 text-xs font-bold text-[#0B2E22] hover:bg-[#0B2E22] hover:text-[#E1FF04]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {t("console.addField")}
                      </button>
                    </div>

                    <div className="space-y-2">
                      {issueRows.map((row) => (
                        <div key={row.id} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={row.key}
                            onChange={(e) =>
                              setIssueRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id ? { ...r, key: e.target.value } : r
                                )
                              )
                            }
                            placeholder={t("console.fieldName")}
                            className="w-2/5 rounded-xl border border-[#0B2E22]/12 bg-white px-3 py-2 font-mono text-xs font-semibold text-[#0B2E22] placeholder:text-[#0B2E22]/35 focus:border-[#0B2E22] focus:outline-none"
                          />
                          <input
                            type="text"
                            value={row.value}
                            onChange={(e) =>
                              setIssueRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id ? { ...r, value: e.target.value } : r
                                )
                              )
                            }
                            placeholder={t("console.fieldValue")}
                            className="flex-1 rounded-xl border border-[#0B2E22]/12 bg-white px-3 py-2 text-xs font-medium text-[#0B2E22] placeholder:text-[#0B2E22]/35 focus:border-[#0B2E22] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setIssueRows((prev) =>
                                prev.length > 1 ? prev.filter((r) => r.id !== row.id) : prev
                              )
                            }
                            disabled={issueRows.length <= 1}
                            className="cursor-pointer rounded-full p-1.5 text-[#0B2E22]/40 hover:bg-[#FF3B30]/12 hover:text-[#FF3B30] disabled:opacity-30"
                            title={t("common.cancel")}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <GeoPhotoCapture
                    value={issueGeoEvidence}
                    onChange={setIssueGeoEvidence}
                  />

                  {issueError && (
                    <div className="rounded-2xl border border-[#FF3B30]/35 bg-[#FFF5F5] px-3.5 py-2.5 text-xs font-bold text-[#B42318]">
                      {issueError}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-3 pt-1">
                    <MagneticButton
                      type="submit"
                      variant="dark"
                      size="md"
                      hideIcon
                      disabled={issuing}
                    >
                      {issuing ? (
                        <Loader2 className="h-4 w-4 animate-spin text-[#E1FF04]" />
                      ) : (
                        <ShieldCheck className="h-4 w-4 text-[#E1FF04]" />
                      )}
                      {issuing ? t("console.signingBtn") : t("console.issueBtn")}
                    </MagneticButton>
                  </div>
                </form>
              </SpotlightBentoCard>

              {/* Right: Deep Forest Zero-PII Commitment Preview */}
              <aside className="space-y-4 xl:col-span-5">
                <SpotlightBentoCard
                  variant="dark"
                  spotlightTone="cyan"
                  contentClassName="p-5"
                >
                  <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
                    <div className="flex items-center gap-2">
                      <Lock className="h-4 w-4 text-[#14C8FF]" />
                      <h4 className="font-mono text-xs font-extrabold uppercase tracking-wider text-white">
                        {t("console.livePreviewTitle")}
                      </h4>
                    </div>
                    <span className="rounded-full bg-[#E1FF04] px-2.5 py-0.5 font-mono text-[10px] font-extrabold text-[#0B2E22]">
                      {t("console.zeroPiiBadge")}
                    </span>
                  </div>

                  <p className="mt-3 text-xs leading-relaxed text-white/70">
                    {t("console.livePreviewHint")}
                  </p>
                  <pre className="mt-3 overflow-x-auto rounded-2xl border border-white/10 bg-[#071F17] p-4 font-mono text-[11px] leading-relaxed text-[#14C8FF]">
                    {JSON.stringify(publicPreviewJson, null, 2)}
                  </pre>
                </SpotlightBentoCard>

                <div className="overflow-hidden rounded-[28px] border border-[#0B2E22]/10 bg-white shadow-[0_14px_34px_-24px_rgba(11,46,34,0.16)]">
                  <div className="flex items-center justify-between border-b border-[#0B2E22]/8 bg-[#FAF9F6] px-5 py-3">
                    <div className="flex items-center gap-2">
                      <EyeOff className="h-4 w-4 text-[#0B2E22]" />
                      <h4 className="font-mono text-[11px] font-extrabold uppercase tracking-wider text-[#0B2E22]">
                        {t("console.vaultTitle")}
                      </h4>
                    </div>
                    <span className="rounded-full bg-[#0B2E22] px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#E1FF04]">
                      {t("console.vaultFieldsCount", {
                        count: Object.keys(previewFields).length,
                      })}
                    </span>
                  </div>
                  <div className="p-4">
                    {Object.keys(previewFields).length === 0 && !issueGeoEvidence ? (
                      <p className="text-xs text-[#0B2E22]/55">
                        {t("console.vaultEmpty")}
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {Object.keys(previewFields).length > 0 && (
                          <dl className="grid grid-cols-2 gap-2">
                            {Object.entries(previewFields).map(([k, v]) => (
                              <div
                                key={k}
                                className="rounded-2xl border border-[#0B2E22]/8 bg-[#FAF9F6] px-3 py-2"
                              >
                                <dt className="truncate font-mono text-[10px] text-[#0B2E22]/50">
                                  {k}
                                </dt>
                                <dd className="truncate text-xs font-extrabold text-[#0B2E22]">
                                  {v || "—"}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        )}
                        {issueGeoEvidence && (
                          <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-300/70 bg-emerald-50 px-3 py-2.5">
                            <span className="font-mono text-[11px] font-extrabold text-[#0B2E22]">
                              [{t("geo.vaultPhotoLabel")} · {issuePhotoSizeKb} KB]
                            </span>
                            <span className="font-mono text-[9.5px] font-bold text-[#15803D]">
                              {t("geo.vaultPhotoTag")}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </aside>
            </motion.div>
          )}

          {/* SUB-VIEW 2: MANAGE RECORDS TABLE */}
          {subView === "records" && (
            <motion.section
              key="sub-records"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden rounded-[28px] border border-[#0B2E22]/10 bg-white shadow-[0_18px_40px_-26px_rgba(11,46,34,0.18)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#0B2E22]/8 px-5 py-4">
                <div>
                  <h3 className="font-display text-sm font-extrabold text-[#0B2E22]">
                    {t("console.tabRecords")}
                  </h3>
                  <p className="text-[11px] text-[#0B2E22]/55">
                    {t("console.registrySubtitle")}
                    {peerRecordCount > 0 && (
                      <span className="ml-1 font-bold text-[#0B2E22]/70">
                        {t("console.peerExcluded", { count: peerRecordCount })}
                      </span>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#0B2E22]/40" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t("console.searchPlaceholder")}
                      className="w-52 rounded-full border border-[#0B2E22]/12 bg-[#F1F2EE] py-1.5 pl-9 pr-3.5 text-xs font-medium text-[#0B2E22] focus:border-[#0B2E22] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <select
                    value={deptFilter}
                    onChange={(e) => setDeptFilter(e.target.value)}
                    className="rounded-full border border-[#0B2E22]/12 bg-[#F1F2EE] px-3 py-1.5 text-xs font-bold text-[#0B2E22] focus:border-[#0B2E22] focus:bg-white focus:outline-none"
                  >
                    <option value="ALL">{t("common.allDepartments")}</option>
                    {DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>
                        {t(DEPT_SHORT_KEYS[d] ?? d)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                {loading ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-xs font-medium text-[#0B2E22]/55">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t("common.loading")}
                  </div>
                ) : filteredRecords.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[#0B2E22]/55">
                    {t("console.emptyFiltered")}
                  </div>
                ) : (
                  <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#0B2E22]/8 bg-[#FAF9F6] font-mono text-[10px] font-extrabold uppercase tracking-wider text-[#0B2E22]/55">
                        <th className="px-5 py-3">{t("common.recordId")}</th>
                        <th className="px-3 py-3">{t("common.department")}</th>
                        <th className="px-3 py-3">{t("common.version")}</th>
                        <th className="px-3 py-3">{t("common.status")}</th>
                        <th className="px-3 py-3">{t("console.colIssuerKey")}</th>
                        <th className="px-5 py-3 text-right">{t("common.actions")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#0B2E22]/6">
                      {filteredRecords.map((rec) => {
                        const isRevoked = rec.status === "REVOKED";
                        const hasDeptAccess = canModifyDept(rec.dept);
                        const deptHint = t("auth.requiresScope", { dept: rec.dept });
                        return (
                          <tr
                            key={`${rec.dept}-${rec.record_id}`}
                            className="transition hover:bg-[#F1F2EE]/55"
                          >
                            <td className="px-5 py-3.5">
                              <div className="font-mono font-extrabold text-[#0B2E22]">
                                {rec.record_id}
                              </div>
                              <div className="mt-0.5 text-[10px] text-[#0B2E22]/50">
                                {t("common.leafIndex")} #{rec.leaf_index} ·{" "}
                                {formatEpoch(rec.issued_at)}
                              </div>
                            </td>
                            <td className="px-3 py-3.5">
                              <span
                                className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                                  DEPT_BADGE_CLASSES[rec.dept] ??
                                  "border-[#0B2E22]/15 bg-[#F1F2EE] text-[#0B2E22]"
                                }`}
                              >
                                {t(DEPT_SHORT_KEYS[rec.dept] ?? rec.dept)}
                              </span>
                            </td>
                            <td className="px-3 py-3.5 font-mono font-extrabold text-[#0B2E22]">
                              v{rec.latest_version}
                            </td>
                            <td className="px-3 py-3.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                                    isRevoked
                                      ? "bg-[#FF3B30] text-white"
                                      : rec.status === "CORRECTED"
                                        ? "bg-amber-100 text-amber-900"
                                        : "bg-[#0B2E22] text-[#E1FF04]"
                                  }`}
                                >
                                  {t(STATUS_KEYS[rec.status] ?? rec.status)}
                                </span>
                                {rec.is_shredded && (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-900">
                                    <Flame className="h-2.5 w-2.5" />
                                    {t("console.shredBadge")}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-3.5 font-mono text-[11px] font-semibold text-[#0B2E22]/70">
                              {rec.issuer_kid}
                            </td>
                            <td className="px-5 py-3.5">
                              <div className="flex items-center justify-end gap-1.5">
                                {onVerifyRecord && (
                                  <button
                                    type="button"
                                    onClick={() => onVerifyRecord(rec.record_id, rec.dept)}
                                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#0B2E22] px-3 py-1 text-[11px] font-bold text-[#E1FF04] transition hover:bg-[#144333]"
                                  >
                                    {t("common.verify")} →
                                  </button>
                                )}
                                {!hasDeptAccess && (
                                  <span
                                    title={deptHint}
                                    className="inline-flex items-center gap-1 rounded-full border border-[#0B2E22]/12 bg-[#FAF9F6] px-2 py-1 text-[10px] font-bold text-[#0B2E22]/55"
                                  >
                                    <Lock className="h-2.5 w-2.5 shrink-0" />
                                    {rec.dept}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void openCorrectModal(rec)}
                                  disabled={isRevoked || !hasDeptAccess}
                                  title={!hasDeptAccess ? deptHint : undefined}
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#0B2E22]/15 bg-white px-2.5 py-1 text-[11px] font-bold text-[#0B2E22] hover:bg-[#F1F2EE] disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <FileEdit className="h-3 w-3" />
                                  v{rec.latest_version + 1}+
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRevokeTarget(rec);
                                    setRevokeReasonText("");
                                    setRevokeRecordError(null);
                                  }}
                                  disabled={isRevoked || !hasDeptAccess}
                                  title={!hasDeptAccess ? deptHint : undefined}
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#FF3B30]/35 bg-[#FFF5F5] px-2.5 py-1 text-[11px] font-bold text-[#FF3B30] hover:bg-[#FF3B30] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  {t("console.revokeBtn")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShredTarget(rec);
                                    setShredError(null);
                                  }}
                                  disabled={rec.is_shredded || !hasDeptAccess}
                                  title={!hasDeptAccess ? deptHint : undefined}
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <Flame className="h-3 w-3" />
                                  {t("console.shredAction")}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </motion.section>
          )}

          {/* SUB-VIEW 3: ISSUER KEY LIFECYCLE */}
          {subView === "keys" && (
            <motion.div
              key="sub-keys"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="space-y-5"
            >
              {loading ? (
                <div className="flex items-center justify-center gap-2 rounded-[28px] border border-[#0B2E22]/10 bg-white py-12 text-xs text-[#0B2E22]/55">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t("common.loading")}
                </div>
              ) : (
                <>
                  <section>
                    <h3 className="mb-3 font-mono text-[11px] font-extrabold uppercase tracking-wider text-[#0B2E22]/60">
                      {t("console.deptKeysHeading", { count: deptKeys.length })}
                    </h3>
                    <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                      {deptKeys.map((k) => renderKeyCard(k, false))}
                    </div>
                  </section>

                  <section>
                    <h3 className="mb-3 font-mono text-[11px] font-extrabold uppercase tracking-wider text-[#0B2E22]/60">
                      {t("console.logKeysHeading", { count: logKeys.length })}
                    </h3>
                    <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                      {logKeys.map((k) => renderKeyCard(k, true))}
                    </div>
                  </section>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Modal: Append Correction (v2+) */}
      <AnimatePresence>
        {correctTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2E22]/55 p-4 backdrop-blur-sm"
            onClick={() => !correctSubmitting && setCorrectTarget(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-xl overflow-hidden rounded-[28px] border border-[#0B2E22]/15 bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between bg-[#0B2E22] px-5 py-4 text-white">
                <div>
                  <h3 className="font-display text-sm font-extrabold">
                    {t("console.correctTitle")} (v{correctTarget.latest_version + 1})
                  </h3>
                  <p className="font-mono text-xs text-[#14C8FF]">
                    {t(DEPT_SHORT_KEYS[correctTarget.dept] ?? correctTarget.dept)} ·{" "}
                    {correctTarget.record_id}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !correctSubmitting && setCorrectTarget(null)}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form onSubmit={handleCorrectSubmit} className="space-y-4 p-5">
                <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900">
                  {t("console.appendOnlyNote", { version: correctTarget.latest_version })}
                </div>
                {correctLoading ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#0B2E22]/55">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t("console.loadingFields")}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-[#0B2E22]">
                        {t("console.updatedFields")}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCorrectRows((prev) => [...prev, makeRow("", "")])}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#0B2E22]/15 bg-[#F1F2EE] px-2.5 py-1 text-xs font-bold"
                      >
                        <Plus className="h-3 w-3" /> {t("console.addField")}
                      </button>
                    </div>
                    <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                      {correctRows.map((row) => (
                        <div key={row.id} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={row.key}
                            onChange={(e) =>
                              setCorrectRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id ? { ...r, key: e.target.value } : r
                                )
                              )
                            }
                            className="w-2/5 rounded-xl border border-[#0B2E22]/15 px-3 py-1.5 font-mono text-xs"
                          />
                          <input
                            type="text"
                            value={row.value}
                            onChange={(e) =>
                              setCorrectRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id ? { ...r, value: e.target.value } : r
                                )
                              )
                            }
                            className="flex-1 rounded-xl border border-[#0B2E22]/15 px-3 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setCorrectRows((prev) =>
                                prev.length > 1 ? prev.filter((r) => r.id !== row.id) : prev
                              )
                            }
                            disabled={correctRows.length <= 1}
                            className="cursor-pointer rounded-full p-1.5 text-[#0B2E22]/40 hover:bg-[#FF3B30]/12 hover:text-[#FF3B30] disabled:opacity-30"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <GeoPhotoCapture
                  compact
                  value={correctGeoEvidence}
                  onChange={setCorrectGeoEvidence}
                />
                {correctError && (
                  <div className="rounded-2xl border border-[#FF3B30]/35 bg-[#FFF5F5] px-3 py-2 text-xs font-bold text-[#B42318]">
                    {correctError}
                  </div>
                )}
                <div className="flex justify-end gap-2 border-t border-[#0B2E22]/8 pt-3">
                  <button
                    type="button"
                    onClick={() => setCorrectTarget(null)}
                    className="cursor-pointer rounded-full border border-[#0B2E22]/15 px-4 py-2 text-xs font-bold text-[#0B2E22]"
                  >
                    {t("common.cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={correctSubmitting || correctLoading}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#0B2E22] px-4 py-2 text-xs font-extrabold text-[#E1FF04] hover:bg-[#144333] disabled:opacity-60"
                  >
                    {correctSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {t("console.logVersionBtn", { version: correctTarget.latest_version + 1 })}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal: Revoke Record */}
      <AnimatePresence>
        {revokeTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2E22]/55 p-4 backdrop-blur-sm"
            onClick={() => !revokingRecord && setRevokeTarget(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-md overflow-hidden rounded-[28px] border border-[#0B2E22]/15 bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between bg-[#0B2E22] px-5 py-4 text-white">
                <div>
                  <h3 className="font-display text-sm font-extrabold">
                    {t("console.revokeTitle")}
                  </h3>
                  <p className="font-mono text-xs text-[#FF8A84]">
                    {revokeTarget.record_id}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !revokingRecord && setRevokeTarget(null)}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form onSubmit={handleRevokeRecordSubmit} className="space-y-4 p-5">
                <p className="text-xs text-[#0B2E22]/70">
                  {t("console.revokeBody", { version: revokeTarget.latest_version + 1 })}
                </p>
                <input
                  type="text"
                  value={revokeReasonText}
                  onChange={(e) => setRevokeReasonText(e.target.value)}
                  placeholder={t("console.revokePlaceholder")}
                  className="w-full rounded-2xl border border-[#0B2E22]/15 px-3.5 py-2.5 text-xs"
                />
                {revokeRecordError && (
                  <div className="rounded-2xl border border-[#FF3B30]/35 bg-[#FFF5F5] px-3 py-2 text-xs font-bold text-[#B42318]">
                    {revokeRecordError}
                  </div>
                )}
                <div className="flex justify-end gap-2 border-t border-[#0B2E22]/8 pt-3">
                  <button
                    type="button"
                    onClick={() => setRevokeTarget(null)}
                    className="cursor-pointer rounded-full border border-[#0B2E22]/15 px-4 py-2 text-xs font-bold text-[#0B2E22]"
                  >
                    {t("common.cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={revokingRecord}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#FF3B30] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#E03227] disabled:opacity-60"
                  >
                    {revokingRecord && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {t("console.confirmRevoke")}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal: Crypto-Shred PII (DPDP) */}
      <AnimatePresence>
        {shredTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2E22]/55 p-4 backdrop-blur-sm"
            onClick={() => !shredding && setShredTarget(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-md overflow-hidden rounded-[28px] border border-[#0B2E22]/15 bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between bg-[#0B2E22] px-5 py-4 text-white">
                <div className="flex items-center gap-2">
                  <Flame className="h-4.5 w-4.5 text-[#E1FF04]" />
                  <div>
                    <h3 className="font-display text-sm font-extrabold">
                      {t("console.shredModalTitle")}
                    </h3>
                    <p className="font-mono text-xs text-white/70">
                      {shredTarget.record_id}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => !shredding && setShredTarget(null)}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-4 p-5">
                <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-950">
                  {t("console.shredConfirm")}
                </div>
                {shredError && (
                  <div className="rounded-2xl border border-[#FF3B30]/35 bg-[#FFF5F5] px-3 py-2 text-xs font-bold text-[#B42318]">
                    {shredError}
                  </div>
                )}
                <div className="flex justify-end gap-2 border-t border-[#0B2E22]/8 pt-3">
                  <button
                    type="button"
                    onClick={() => setShredTarget(null)}
                    className="cursor-pointer rounded-full border border-[#0B2E22]/15 px-4 py-2 text-xs font-bold text-[#0B2E22]"
                  >
                    {t("common.cancel")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleShredSubmit()}
                    disabled={shredding}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-amber-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-amber-700 disabled:opacity-60"
                  >
                    {shredding && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {t("console.shredDestroyBtn")}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal: Rotate Key */}
      <AnimatePresence>
        {rotateTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2E22]/55 p-4 backdrop-blur-sm"
            onClick={() => !rotatingKey && setRotateTarget(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-md overflow-hidden rounded-[28px] border border-[#0B2E22]/15 bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between bg-[#0B2E22] px-5 py-4 text-white">
                <div>
                  <h3 className="font-display text-sm font-extrabold">
                    {t("console.rotateTitle")}
                  </h3>
                  <p className="text-xs text-white/70">
                    {rotateTarget.entity} · {t("console.rotateCurrent")}{" "}
                    <span className="font-mono text-[#E1FF04]">{rotateTarget.key_id}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !rotatingKey && setRotateTarget(null)}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form onSubmit={handleRotateKeySubmit} className="space-y-4 p-5">
                <div>
                  <label className="mb-1 block text-xs font-extrabold text-[#0B2E22]">
                    {t("console.newKeyId")}
                  </label>
                  <input
                    type="text"
                    value={newKeyId}
                    onChange={(e) => setNewKeyId(e.target.value)}
                    className="w-full rounded-2xl border border-[#0B2E22]/15 px-3.5 py-2 font-mono text-xs"
                  />
                </div>
                <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[#0B2E22]/10 bg-[#FAF9F6] p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={rotateRevokeOld}
                    onChange={(e) => setRotateRevokeOld(e.target.checked)}
                    className="mt-0.5 accent-[#0B2E22]"
                  />
                  <span>
                    <strong className="text-[#0B2E22]">{t("console.revokeOld")}</strong>
                    <span className="block text-[11px] text-[#0B2E22]/55">
                      {t("console.revokeOldHint")}
                    </span>
                  </span>
                </label>
                <input
                  type="text"
                  value={rotateReason}
                  onChange={(e) => setRotateReason(e.target.value)}
                  placeholder={t("console.rotatePlaceholder")}
                  className="w-full rounded-2xl border border-[#0B2E22]/15 px-3.5 py-2 text-xs"
                />
                {rotateKeyError && (
                  <div className="rounded-2xl border border-[#FF3B30]/35 bg-[#FFF5F5] px-3 py-2 text-xs font-bold text-[#B42318]">
                    {rotateKeyError}
                  </div>
                )}
                <div className="flex justify-end gap-2 border-t border-[#0B2E22]/8 pt-3">
                  <button
                    type="button"
                    onClick={() => setRotateTarget(null)}
                    className="cursor-pointer rounded-full border border-[#0B2E22]/15 px-4 py-2 text-xs font-bold text-[#0B2E22]"
                  >
                    {t("common.cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={rotatingKey}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#0B2E22] px-4 py-2 text-xs font-extrabold text-[#E1FF04] hover:bg-[#144333] disabled:opacity-60"
                  >
                    {rotatingKey && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {t("console.rotateKey")}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal: Revoke Compromised Key */}
      <AnimatePresence>
        {revokeKeyTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2E22]/55 p-4 backdrop-blur-sm"
            onClick={() => !revokingKey && setRevokeKeyTarget(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-md overflow-hidden rounded-[28px] border border-[#0B2E22]/15 bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between bg-[#0B2E22] px-5 py-4 text-white">
                <div>
                  <h3 className="font-display text-sm font-extrabold">
                    {t("console.revokeKeyTitle")}
                  </h3>
                  <p className="font-mono text-xs text-[#FF8A84]">
                    {revokeKeyTarget.entity} · {revokeKeyTarget.key_id}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !revokingKey && setRevokeKeyTarget(null)}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form onSubmit={handleRevokeKeySubmit} className="space-y-4 p-5">
                <div className="rounded-2xl border border-[#FF3B30]/30 bg-[#FFF5F5] p-3 text-xs text-[#B42318]">
                  {t("console.revokeKeyNote")}
                </div>
                <input
                  type="text"
                  value={revokeKeyReason}
                  onChange={(e) => setRevokeKeyReason(e.target.value)}
                  placeholder={t("console.revokeKeyPlaceholder")}
                  className="w-full rounded-2xl border border-[#0B2E22]/15 px-3.5 py-2 text-xs"
                />
                {revokeKeyError && (
                  <div className="rounded-2xl border border-[#FF3B30]/35 bg-[#FFF5F5] px-3 py-2 text-xs font-bold text-[#B42318]">
                    {revokeKeyError}
                  </div>
                )}
                <div className="flex justify-end gap-2 border-t border-[#0B2E22]/8 pt-3">
                  <button
                    type="button"
                    onClick={() => setRevokeKeyTarget(null)}
                    className="cursor-pointer rounded-full border border-[#0B2E22]/15 px-4 py-2 text-xs font-bold text-[#0B2E22]"
                  >
                    {t("common.cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={revokingKey}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#FF3B30] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#E03227] disabled:opacity-60"
                  >
                    {revokingKey && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {t("console.revokeKey")}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <PrintableCertificate
        open={certModalOpen}
        onClose={() => setCertModalOpen(false)}
        proof={certModalProof}
        verdictTone="emerald"
        holderToken={certModalHolderToken}
      />
    </div>
  );
}

export default DepartmentConsole;
