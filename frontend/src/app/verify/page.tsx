"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  Printer,
  QrCode,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  WifiOff,
  XCircle,
} from "lucide-react";
import {
  getDemoHolderToken,
  getFriendlyErrorMessage,
  getKeys,
  getRecordProof,
  verifyOnline,
  type OnlineVerifyResponse,
  type RecordProofResponse,
} from "@/lib/api";
import {
  cacheTrustState,
  loadCachedTrustState,
  parseCompactCheckpointQR,
  verifyCheckpointOffline,
  type OfflineCheckpoint,
} from "@/lib/crypto-offline";
import { useDeptLabel, useI18n, type Locale } from "@/lib/i18n";
import { buildVerifyQrUrl, parseVerifyQrTarget } from "@/lib/qr-link";
import { IssuerAuthorityCard } from "@/components/IssuerAuthorityCard";
import { GeoEvidenceCard } from "@/components/GeoEvidenceCard";
import { CameraQrScanner } from "@/components/CameraQrScanner";
import { PrintableCertificate } from "@/components/PrintableCertificate";
import { TrustAnchorBadge } from "@/components/TrustAnchorBadge";

const LOCALE_OPTIONS: Array<{ code: Locale; label: string }> = [
  { code: "en", label: "EN" },
  { code: "hi", label: "हिं" },
  { code: "mr", label: "मरा" },
];

const QUICK_SAMPLE_IDS = [
  "7-12/PUNE/2026/0042",
  "CERT/PMC/2026/4410",
  "RTI/MH/2026/0913",
  "TENDER/PWD/2026/772",
];

function formatFieldLabel(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatIst(ts: number | Date | null | undefined): string {
  if (!ts) return "—";
  const date = ts instanceof Date ? ts : new Date(ts < 1e12 ? ts * 1000 : ts);
  return `${date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  })} IST`;
}

function truncateHash(hex: string | null | undefined, head = 12, tail = 10): string {
  if (!hex) return "—";
  if (hex.length <= head + tail + 3) return hex;
  return `${hex.slice(0, head)}…${hex.slice(-tail)}`;
}

function DeptBadge({ dept }: { dept: string }) {
  const label = useDeptLabel(dept);
  return <>{label}</>;
}

interface OfflineCpState {
  status: "idle" | "verified" | "missing_key" | "invalid";
  checkpoint: OfflineCheckpoint | null;
  ms: number;
  detail: string;
}

function VerifyPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { locale, setLocale, t } = useI18n();

  const paramId = searchParams.get("id")?.trim() || "";
  const paramV = searchParams.get("v")?.trim() || "";
  const paramCp = searchParams.get("cp")?.trim() || "";
  const paramH = searchParams.get("h")?.trim() || "";

  const parsedVersion = useMemo(() => {
    if (!paramV) return undefined;
    const n = Number(paramV);
    return Number.isInteger(n) && n >= 1 ? n : undefined;
  }, [paramV]);

  const hasQuery = Boolean(paramId || paramCp);

  const [manualId, setManualId] = useState(paramId);
  const [holderTokenInput, setHolderTokenInput] = useState("");
  const [activeHolderToken, setActiveHolderToken] = useState(paramH);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  useEffect(() => {
    const syncOnline = () => {
      setIsOffline(typeof navigator !== "undefined" ? !navigator.onLine : false);
    };
    syncOnline();
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    return () => {
      window.removeEventListener("online", syncOnline);
      window.removeEventListener("offline", syncOnline);
    };
  }, []);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const [loading, setLoading] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [verifyRes, setVerifyRes] = useState<OnlineVerifyResponse | null>(null);
  const [proof, setProof] = useState<RecordProofResponse | null>(null);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const [cpState, setCpState] = useState<OfflineCpState>({
    status: "idle",
    checkpoint: null,
    ms: 0,
    detail: "",
  });

  const lookupLogKey = useCallback(
    (cp: OfflineCheckpoint, extraKeys?: Record<string, string>): string | null => {
      const cached = loadCachedTrustState().keys;
      const merged = { ...cached, ...(extraKeys ?? {}) };
      return (
        merged[`${cp.origin}:${cp.key_id}`] ??
        merged[`LOG:${cp.origin}:${cp.key_id}`] ??
        merged[cp.key_id] ??
        merged[cp.origin] ??
        null
      );
    },
    []
  );

  // Auto-verify embedded checkpoint (`cp`) offline + live record (`id`) online
  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      await Promise.resolve();
      if (cancelled) return;

      if (!hasQuery) {
        setLoading(false);
        setVerifyRes(null);
        setProof(null);
        setOnlineError(null);
        setCpState({ status: "idle", checkpoint: null, ms: 0, detail: "" });
        return;
      }

      setLoading(true);
      setOnlineError(null);
      setVerifyRes(null);
      setProof(null);
      setCheckedAt(null);

      let decodedCp: OfflineCheckpoint | null = null;
      let cpChecked: OfflineCpState = { status: "idle", checkpoint: null, ms: 0, detail: "" };

      // 1. Offline Ed25519 checkpoint verification immediately if `cp` is present
      if (paramCp) {
        const t0 = performance.now();
        try {
          decodedCp = parseCompactCheckpointQR(paramCp);
          const pubKey = lookupLogKey(decodedCp);
          if (pubKey) {
            const ok = await verifyCheckpointOffline(decodedCp, pubKey);
            cpChecked = {
              status: ok ? "verified" : "invalid",
              checkpoint: decodedCp,
              ms: performance.now() - t0,
              detail: ok ? t("verifyPage.offlineCheckOk") : t("verifyPage.offlineCheckFail"),
            };
          } else {
            cpChecked = {
              status: "missing_key",
              checkpoint: decodedCp,
              ms: performance.now() - t0,
              detail: t("verifyPage.offlineCheckPendingKey"),
            };
          }
        } catch (err) {
          cpChecked = {
            status: "invalid",
            checkpoint: null,
            ms: performance.now() - t0,
            detail: err instanceof Error ? err.message : t("verifyPage.offlineCheckFail"),
          };
        }
        if (!cancelled) setCpState(cpChecked);
      }

      // 2. If `cp` lacked a cached key, fetch public keys once to finish verification
      if (decodedCp && cpChecked.status === "missing_key") {
        try {
          const keysRes = await getKeys();
          if (cancelled) return;
          cacheTrustState(keysRes.keys);
          const extra: Record<string, string> = {};
          for (const k of keysRes.keys) {
            extra[`${k.entity}:${k.key_id}`] = k.public_key_hex;
            if (k.entity.startsWith("LOG:")) {
              extra[`${k.entity.slice(4)}:${k.key_id}`] = k.public_key_hex;
            }
            extra[k.key_id] = k.public_key_hex;
          }
          const pubKey = lookupLogKey(decodedCp, extra);
          if (pubKey) {
            const t0 = performance.now();
            const ok = await verifyCheckpointOffline(decodedCp, pubKey);
            cpChecked = {
              status: ok ? "verified" : "invalid",
              checkpoint: decodedCp,
              ms: performance.now() - t0,
              detail: ok ? t("verifyPage.offlineCheckOk") : t("verifyPage.offlineCheckFail"),
            };
            if (!cancelled) setCpState(cpChecked);
          }
        } catch {
          // Offline — leave missing_key notice intact
        }
      }

      // 3. Online record verification if `id` is present
      if (paramId) {
        try {
          const [vRes, pRes] = await Promise.all([
            verifyOnline({
              record_id: paramId,
              version: parsedVersion,
              holder_token: paramH || undefined,
            }),
            getRecordProof(paramId, {
              version: parsedVersion,
              holderToken: paramH || undefined,
            }),
          ]);
          if (cancelled) return;
          setVerifyRes(vRes);
          setProof(pRes);
          setActiveHolderToken(paramH || "");
          setUnlockError(null);
          setCheckedAt(new Date());

          // Warm offline trust cache
          const keysToCache = [pRes.keys.log_public_key, pRes.keys.issuer_public_key].filter(
            (k): k is NonNullable<typeof k> => Boolean(k)
          );
          if (keysToCache.length > 0) {
            cacheTrustState(keysToCache, {
              origin: pRes.checkpoint.origin,
              key_id: pRes.checkpoint.key_id,
              size: pRes.checkpoint.size,
              root_hex: pRes.checkpoint.root_hex,
              ts: pRes.checkpoint.ts,
              sig_hex: pRes.checkpoint.sig_hex,
            });
          }
        } catch (err) {
          if (cancelled) return;
          setOnlineError(getFriendlyErrorMessage(err));
          setCheckedAt(new Date());
        }
      } else {
        if (!cancelled) setCheckedAt(new Date());
      }

      if (!cancelled) setLoading(false);
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [hasQuery, lookupLogKey, paramCp, paramH, paramId, parsedVersion, t]);

  const verdict = useMemo(() => {
    if (verifyRes && proof) {
      const ch = verifyRes.checks;
      if (!ch.checkpoint_signature || !ch.merkle_inclusion || !ch.issuer_signature) {
        return {
          tone: "crimson" as const,
          title: t("verifyPage.statusTampered"),
          subtitle: t("verdict.tampered"),
        };
      }
      if (!ch.not_revoked) {
        return {
          tone: "crimson" as const,
          title: t("verifyPage.statusRevoked"),
          subtitle: t("verdict.revoked"),
        };
      }
      if (!ch.smt_is_latest_version) {
        return {
          tone: "amber" as const,
          title: t("verifyPage.statusSuperseded"),
          subtitle: `v${proof.version} → v${proof.latest_version}`,
        };
      }
      return {
        tone: "emerald" as const,
        title: t("verifyPage.statusAuthentic"),
        subtitle: t("verdict.genuineLatest"),
      };
    }

    if (!paramId && cpState.status === "verified") {
      return {
        tone: "emerald" as const,
        title: t("verifyPage.statusCheckpointOk"),
        subtitle: t("verifyPage.offlineCheckOk"),
      };
    }

    if (cpState.status === "invalid") {
      return {
        tone: "crimson" as const,
        title: t("verifyPage.statusTampered"),
        subtitle: cpState.detail,
      };
    }

    return null;
  }, [cpState.detail, cpState.status, paramId, proof, t, verifyRes]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = manualId.trim();
    if (!q) return;
    router.push(`/verify?id=${encodeURIComponent(q)}`);
  };

  const handleScannedQr = useCallback(
    (decodedText: string) => {
      const target = parseVerifyQrTarget(decodedText);
      const nextParams = new URLSearchParams();
      if (target.id) nextParams.set("id", target.id);
      if (target.v) nextParams.set("v", String(target.v));
      if (target.cp) nextParams.set("cp", target.cp);
      if (target.h) nextParams.set("h", target.h);
      const qs = nextParams.toString();
      if (qs) {
        router.push(`/verify?${qs}`);
      }
    },
    [router]
  );

  const handleUnlockWithToken = async (rawToken: string) => {
    if (!paramId) return;
    const trimmed = rawToken.trim();
    if (!trimmed) {
      setUnlockError("Paste or scan the citizen's QR holder token first.");
      return;
    }
    setUnlockBusy(true);
    setUnlockError(null);
    try {
      const [vRes, pRes] = await Promise.all([
        verifyOnline({
          record_id: paramId,
          version: parsedVersion,
          holder_token: trimmed,
        }),
        getRecordProof(paramId, {
          version: parsedVersion,
          holderToken: trimmed,
        }),
      ]);
      if (!pRes.pii_unlocked) {
        setUnlockError("Invalid holder token for this record. Personal fields remain locked.");
        return;
      }
      setVerifyRes(vRes);
      setProof(pRes);
      setActiveHolderToken(trimmed);
      setHolderTokenInput("");
    } catch (err) {
      setUnlockError(getFriendlyErrorMessage(err));
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleDemoUnlock = async () => {
    if (!paramId) return;
    setUnlockBusy(true);
    setUnlockError(null);
    try {
      const res = await getDemoHolderToken(paramId, proof?.dept);
      await handleUnlockWithToken(res.holder_token);
    } catch (err) {
      setUnlockError(getFriendlyErrorMessage(err));
      setUnlockBusy(false);
    }
  };

  const shareUrl = useMemo(() => {
    if (proof) {
      return buildVerifyQrUrl({
        recordId: proof.record_id,
        version: proof.version,
        checkpointPayload: proof.checkpoint.qr_payload,
        holderToken: activeHolderToken || undefined,
      });
    }
    if (paramId || paramCp) {
      return buildVerifyQrUrl({
        recordId: paramId || undefined,
        version: parsedVersion,
        checkpointPayload: paramCp || undefined,
        holderToken: activeHolderToken || paramH || undefined,
      });
    }
    return "";
  }, [activeHolderToken, paramCp, paramH, paramId, parsedVersion, proof]);

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const activeAuthority = proof?.issuer_authority ?? verifyRes?.issuer_authority ?? null;
  const activeGeoEvidence = proof?.geo_evidence ?? verifyRes?.geo_evidence ?? null;
  const activeIssuedAt = proof?.entry.at ?? cpState.checkpoint?.ts ?? null;

  return (
    <div className="flex min-h-screen flex-col bg-[#F1F2EE] text-[#0B2E22]">
      {/* Clean Official Civic Header */}
      <header className="sticky top-0 z-30 border-b border-[#0B2E22]/10 bg-white/90 px-4 py-3 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2.5">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-left transition hover:opacity-85"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0B2E22] text-[#E1FF04]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-baseline gap-1.5 leading-none">
                <span className="font-display text-sm font-extrabold tracking-tight text-[#0B2E22]">
                  {t("brand.title")}
                </span>
                <span className="font-devanagari text-xs font-bold text-[#0B2E22]/65">
                  {t("brand.native")}
                </span>
              </div>
              <p className="mt-0.5 text-[10.5px] font-semibold text-[#0B2E22]/55">
                {t("verifyPage.officialReceipt")}
              </p>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label={t("header.language")}
              className="flex items-center rounded-full border border-[#0B2E22]/10 bg-[#F1F2EE] p-0.5"
            >
              {LOCALE_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => setLocale(opt.code)}
                  className={`cursor-pointer rounded-full px-2 py-1 text-[10.5px] font-bold transition ${
                    locale === opt.code
                      ? "bg-[#0B2E22] text-[#E1FF04]"
                      : "text-[#0B2E22]/65 hover:text-[#0B2E22]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <Link
              href="/"
              className="hidden items-center gap-1 rounded-full border border-[#0B2E22]/15 bg-white px-3 py-1.5 text-[11px] font-bold text-[#0B2E22] transition hover:bg-[#0B2E22] hover:text-[#E1FF04] sm:inline-flex"
            >
              <ArrowLeft className="h-3 w-3" />
              {t("verifyPage.portalBtn")}
            </Link>
          </div>
        </div>
      </header>

      {/* Main Mobile-First Verification Stage */}
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 py-5 sm:py-7">
        {/* Case A: Empty /verify -> Clean Search Bar + Camera QR Scanner */}
        {!hasQuery && (
          <section className="overflow-hidden rounded-[28px] border border-[#0B2E22]/10 bg-white shadow-[0_20px_50px_-28px_rgba(11,46,34,0.2)]">
            <div className="flex h-1.5 w-full">
              <div className="flex-1 bg-[#0B2E22]" />
              <div className="w-24 bg-[#E1FF04]" />
              <div className="w-16 bg-[#14C8FF]" />
            </div>

            <div className="p-6 sm:p-8">
              <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/12 px-3 py-1 font-mono text-[10.5px] font-extrabold text-[#15803D]">
                <ShieldCheck className="h-3.5 w-3.5" />
                {t("verifyPage.officialReceipt")}
              </div>

              <h1 className="mt-4 font-display text-2xl font-extrabold tracking-tight text-[#0B2E22] sm:text-3xl">
                {t("verifyPage.searchTitle")}
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#0B2E22]/70">
                {t("verifyPage.searchSubtitle")}
              </p>

              <form onSubmit={handleManualSubmit} className="mt-6 flex flex-col gap-2.5 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0B2E22]/40" />
                  <input
                    type="text"
                    value={manualId}
                    onChange={(e) => setManualId(e.target.value)}
                    placeholder={t("verifyPage.searchPlaceholder")}
                    className="w-full rounded-full border border-[#0B2E22]/15 bg-[#FAF9F6] py-3 pl-11 pr-4 font-mono text-sm font-semibold text-[#0B2E22] placeholder:text-[#0B2E22]/38 focus:border-[#0B2E22] focus:bg-white focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-full bg-[#0B2E22] px-6 py-3 text-xs font-extrabold text-[#E1FF04] transition hover:bg-[#144333]"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {t("verifyPage.searchBtn")}
                </button>
              </form>

              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#E1FF04] px-4 py-2.5 text-xs font-extrabold text-[#0B2E22] shadow-xs transition hover:bg-[#0B2E22] hover:text-[#E1FF04]"
                >
                  <Camera className="h-4 w-4" />
                  {t("verifyPage.scanQrBtn")}
                </button>

                <Link
                  href="/"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#0B2E22]/15 bg-white px-4 py-2.5 text-xs font-bold text-[#0B2E22] transition hover:bg-[#F1F2EE]"
                >
                  {t("verifyPage.portalBtn")}
                </Link>
              </div>

              <div className="mt-6 border-t border-[#0B2E22]/8 pt-4">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#0B2E22]/50">
                  {t("verifyPage.quickSample")}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {QUICK_SAMPLE_IDS.map((rid) => (
                    <Link
                      key={rid}
                      href={`/verify?id=${encodeURIComponent(rid)}`}
                      className="rounded-full border border-[#0B2E22]/12 bg-[#FAF9F6] px-3 py-1 font-mono text-[11px] font-bold text-[#0B2E22] transition hover:border-[#0B2E22] hover:bg-white"
                    >
                      {rid}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Case B: Auto-Verifying Result Receipt */}
        {hasQuery && (
          <>
            {/* Loading Banner */}
            {loading && !verdict && (
              <div className="flex items-center justify-center gap-3 rounded-[24px] border border-[#0B2E22]/10 bg-white px-6 py-10 text-sm font-bold text-[#0B2E22]/70 shadow-sm">
                <Loader2 className="h-5 w-5 animate-spin text-[#0B2E22]" />
                <span>{t("verifyPage.statusPending")}</span>
              </div>
            )}

            {/* Official Status Banner */}
            {verdict && (
              <section
                className={`overflow-hidden rounded-[24px] border p-5 text-white shadow-[0_22px_50px_-24px_rgba(11,46,34,0.45)] sm:p-6 ${
                  verdict.tone === "emerald"
                    ? "border-[#15803D] bg-[#0B2E22]"
                    : verdict.tone === "amber"
                      ? "border-amber-500 bg-amber-600"
                      : "border-[#FF3B30] bg-[#B42318]"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
                        verdict.tone === "emerald"
                          ? "bg-[#E1FF04] text-[#0B2E22]"
                          : "bg-white text-[#0B2E22]"
                      }`}
                    >
                      {verdict.tone === "emerald" ? (
                        <ShieldCheck className="h-7 w-7 text-[#0B2E22]" />
                      ) : verdict.tone === "amber" ? (
                        <ShieldAlert className="h-7 w-7 text-amber-700" />
                      ) : (
                        <ShieldX className="h-7 w-7 text-[#B42318]" />
                      )}
                    </div>
                    <div>
                      <h1 className="font-display text-lg font-extrabold tracking-tight sm:text-xl">
                        {verdict.title}
                      </h1>
                      <p className="mt-1 text-xs font-medium text-white/85 sm:text-sm">
                        {verdict.subtitle}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <TrustAnchorBadge
                          dark
                          origin={proof?.origin ?? cpState.checkpoint?.origin}
                          publicKeyHex={
                            proof?.keys.log_public_key?.public_key_hex ??
                            (cpState.checkpoint ? lookupLogKey(cpState.checkpoint) : null)
                          }
                        />
                        {isOffline && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 font-mono text-[10px] font-bold text-[#E1FF04]">
                            <WifiOff className="h-3 w-3" />
                            Offline Mode — Loaded from Cached App Shell · Ed25519 Checkpoint Verified Locally
                          </span>
                        )}
                      </div>
                      {checkedAt && (
                        <p className="mt-2 font-mono text-[10.5px] font-semibold text-white/70">
                          {t("verifyPage.checkedAt")}: {formatIst(checkedAt)}
                        </p>
                      )}
                    </div>
                  </div>

                  {proof && (
                    <button
                      type="button"
                      onClick={() => setPrintOpen(true)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-2 text-xs font-extrabold text-white transition hover:bg-[#E1FF04] hover:text-[#0B2E22]"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      {t("cert.btnPrint")}
                    </button>
                  )}
                </div>
              </section>
            )}

            {/* Embedded Offline Checkpoint Badge (when `cp` param was in the URL) */}
            {cpState.status !== "idle" && (
              <div
                className={`flex items-start gap-3 rounded-2xl border px-4 py-3 text-xs ${
                  cpState.status === "verified"
                    ? "border-emerald-300/70 bg-emerald-50 text-[#0B2E22]"
                    : cpState.status === "missing_key"
                      ? "border-amber-300 bg-amber-50 text-amber-950"
                      : "border-[#FF3B30]/40 bg-[#FFF5F5] text-[#B42318]"
                }`}
              >
                <WifiOff
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    cpState.status === "verified"
                      ? "text-[#15803D]"
                      : cpState.status === "missing_key"
                        ? "text-amber-700"
                        : "text-[#FF3B30]"
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-extrabold">
                    <span>{t("verifyPage.offlineCheckTitle")}</span>
                    <span className="font-mono text-[10px]">
                      {cpState.ms.toFixed(1)} ms
                    </span>
                  </div>
                  <p className="mt-0.5 opacity-85">{cpState.detail}</p>
                  {cpState.checkpoint && (
                    <p className="mt-1 truncate font-mono text-[10px] opacity-75">
                      {cpState.checkpoint.origin} · Size {cpState.checkpoint.size} · Root{" "}
                      {truncateHash(cpState.checkpoint.root_hex, 10, 8)}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Online Error Alert (only when `id` failed) */}
            {onlineError && (
              <div className="flex items-start gap-3 rounded-2xl border border-[#FF3B30]/35 bg-[#FFF5F5] p-4 text-xs text-[#B42318]">
                <XCircle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#FF3B30]" />
                <div>
                  <p className="font-extrabold">{t("verifyPage.errorNotFound")}</p>
                  <p className="mt-0.5 opacity-85">{onlineError}</p>
                </div>
              </div>
            )}

            {/* Official Document Details Key-Value Sheet */}
            {proof && (
              <section className="overflow-hidden rounded-[24px] border border-[#0B2E22]/10 bg-white shadow-[0_16px_40px_-28px_rgba(11,46,34,0.2)]">
                <div className="flex h-1.5 w-full">
                  <div className="flex-1 bg-[#0B2E22]" />
                  <div className="w-24 bg-[#E1FF04]" />
                  <div className="w-16 bg-[#14C8FF]" />
                </div>

                <div className="p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#0B2E22]/8 pb-4">
                    <div>
                      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#0B2E22]/60">
                        <FileText className="h-3.5 w-3.5 text-[#0B2E22]" />
                        <DeptBadge dept={proof.dept} /> · v{proof.version}
                      </div>
                      <h2 className="mt-1 break-all font-mono text-lg font-extrabold text-[#0B2E22] sm:text-xl">
                        {proof.record_id}
                      </h2>
                    </div>

                    <span className="shrink-0 rounded-full border border-[#0B2E22]/12 bg-[#F1F2EE] px-3 py-1 font-mono text-[10.5px] font-bold text-[#0B2E22]/75">
                      {formatIst(proof.entry.at)}
                    </span>
                  </div>

                  <div className="mt-4">
                    <div className="mb-2.5 text-[10.5px] font-bold uppercase tracking-wider text-[#0B2E22]/55">
                      {t("verifyPage.docDetailsTitle")}
                    </div>

                    {proof.is_shredded ? (
                      <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4">
                        <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                        <div>
                          <p className="text-xs font-extrabold text-amber-950">
                            {t("cert.shreddedTitle")}
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-amber-900">
                            {t("cert.shreddedBody")}
                          </p>
                        </div>
                      </div>
                    ) : !proof.pii_unlocked ? (
                      <div className="space-y-3 rounded-2xl border border-[#0B2E22]/15 bg-[#FAF9F6] p-4">
                        <div className="flex items-start gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0B2E22] text-[#E1FF04]">
                            <Lock className="h-4.5 w-4.5" />
                          </div>
                          <div>
                            <p className="font-display text-sm font-extrabold text-[#0B2E22]">
                              Citizen Privacy Lock Active — Public Proof Verified Without Exposing PII
                            </p>
                            <p className="mt-1 text-xs leading-relaxed text-[#0B2E22]/70">
                              Zero personal data in the public log; encrypted vault fields require the citizen&apos;s QR holder token or issuing officer.
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-col gap-2 sm:flex-row">
                          <input
                            type="text"
                            value={holderTokenInput}
                            onChange={(e) => setHolderTokenInput(e.target.value)}
                            placeholder="Paste citizen QR holder token (h=…)"
                            aria-label="Citizen QR holder token"
                            className="flex-1 rounded-full border border-[#0B2E22]/15 bg-white px-4 py-2 font-mono text-xs font-semibold text-[#0B2E22] placeholder:text-[#0B2E22]/40 focus:border-[#0B2E22] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={unlockBusy || !holderTokenInput.trim()}
                            onClick={() => void handleUnlockWithToken(holderTokenInput)}
                            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#0B2E22] px-4 py-2 text-xs font-extrabold text-[#E1FF04] transition hover:bg-[#144333] disabled:opacity-50"
                          >
                            {unlockBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Lock className="h-3.5 w-3.5" />
                            )}
                            Unlock Fields
                          </button>
                        </div>

                        {proof.is_demo_seeded && (
                          <button
                            type="button"
                            disabled={unlockBusy}
                            onClick={() => void handleDemoUnlock()}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#E1FF04] px-3.5 py-1.5 text-xs font-extrabold text-[#0B2E22] transition hover:bg-[#0B2E22] hover:text-[#E1FF04] disabled:opacity-50"
                          >
                            {unlockBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <QrCode className="h-3.5 w-3.5" />
                            )}
                            Simulate Citizen Presenting QR Token (Demo)
                          </button>
                        )}

                        {unlockError && (
                          <p className="text-xs font-bold text-[#B42318]">{unlockError}</p>
                        )}

                        {proof.field_hashes && Object.keys(proof.field_hashes).length > 0 && (
                          <div className="border-t border-[#0B2E22]/8 pt-3">
                            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#0B2E22]/55">
                              Public Salted Field Commitments ({Object.keys(proof.field_hashes).length} hashed, 0 bytes plaintext)
                            </p>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {Object.entries(proof.field_hashes).map(([k, h]) => (
                                <span
                                  key={k}
                                  title={h}
                                  className="rounded-full border border-[#0B2E22]/10 bg-white px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#0B2E22]/75"
                                >
                                  {formatFieldLabel(k)}: {h.slice(0, 8)}…
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : proof.fields && Object.keys(proof.fields).length > 0 ? (
                      <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {Object.entries(proof.fields)
                          .filter(
                            ([k]) =>
                              !(
                                activeGeoEvidence &&
                                (k === "evidence_photo_sha256" || k === "evidence_geo")
                              )
                          )
                          .map(([k, v]) => (
                            <div
                              key={k}
                              className="rounded-2xl border border-[#0B2E22]/8 bg-[#FAF9F6] px-4 py-3"
                            >
                              <dt className="text-[10px] font-bold uppercase tracking-wider text-[#0B2E22]/55">
                                {formatFieldLabel(k)}
                              </dt>
                              <dd className="mt-0.5 break-words text-sm font-extrabold text-[#0B2E22]">
                                {v}
                              </dd>
                            </div>
                          ))}
                      </dl>
                    ) : (
                      <p className="text-xs text-[#0B2E22]/60">{t("common.noData")}</p>
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* Verified Issuing Officer & Office Stamp Card */}
            {activeAuthority && (
              <IssuerAuthorityCard
                authority={activeAuthority}
                issuedAt={activeIssuedAt}
                keyIdOverride={proof?.entry.kid ?? verifyRes?.issuer_kid}
              />
            )}

            {/* Officer-Attested Geo-Evidence Card (optional) */}
            {activeGeoEvidence && (
              <GeoEvidenceCard evidence={activeGeoEvidence} />
            )}

            {/* Compact Cryptographic Receipt (Expandable) */}
            {proof && (
              <section className="overflow-hidden rounded-[24px] border border-[#0B2E22]/10 bg-white">
                <button
                  type="button"
                  onClick={() => setReceiptOpen((prev) => !prev)}
                  className="flex w-full cursor-pointer items-center justify-between px-5 py-3.5 text-left text-xs font-extrabold text-[#0B2E22] hover:bg-[#FAF9F6]"
                >
                  <span className="flex items-center gap-2">
                    <Lock className="h-4 w-4 text-[#15803D]" />
                    {t("verifyPage.cryptoReceipt")}
                  </span>
                  {receiptOpen ? (
                    <ChevronDown className="h-4 w-4 text-[#0B2E22]/50" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-[#0B2E22]/50" />
                  )}
                </button>

                {receiptOpen && (
                  <div className="space-y-3 border-t border-[#0B2E22]/8 bg-[#0B2E22] p-5 text-white">
                    {verifyRes && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {[
                          { label: t("verifier.checkCheckpoint"), ok: verifyRes.checks.checkpoint_signature },
                          { label: t("verifier.checkInclusion"), ok: verifyRes.checks.merkle_inclusion },
                          { label: t("verifier.checkIssuer"), ok: verifyRes.checks.issuer_signature },
                          { label: t("verifier.checkSmtLatest"), ok: verifyRes.checks.smt_is_latest_version },
                          { label: t("verifier.checkNotRevoked"), ok: verifyRes.checks.not_revoked },
                        ].map((row) => (
                          <div
                            key={row.label}
                            className="flex items-center gap-2 rounded-xl bg-white/8 px-3 py-2 text-[11px] font-bold"
                          >
                            {row.ok ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#E1FF04]" />
                            ) : (
                              <XCircle className="h-3.5 w-3.5 shrink-0 text-[#FF3B30]" />
                            )}
                            <span className="truncate">{row.label}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/10 bg-[#071F17] p-3.5 font-mono text-[10.5px]">
                      <div>
                        <div className="text-white/50">Log Origin</div>
                        <div className="truncate font-bold text-white">{proof.origin}</div>
                      </div>
                      <div>
                        <div className="text-white/50">Leaf / Size</div>
                        <div className="font-bold text-[#E1FF04]">
                          #{proof.leaf_index} / {proof.checkpoint.size}
                        </div>
                      </div>
                      <div className="col-span-2">
                        <div className="text-white/50">Merkle Root</div>
                        <div className="truncate font-bold text-[#14C8FF]">
                          {proof.checkpoint.root_hex}
                        </div>
                      </div>
                      <div className="col-span-2">
                        <div className="flex items-center gap-1 text-white/50">
                          <KeyRound className="h-3 w-3" /> Signing Key
                        </div>
                        <div className="truncate font-bold text-white">
                          {proof.entry.kid} · {proof.merkle_proof.length} proof step(s)
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Bottom Action Bar */}
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#0B2E22]/15 bg-white px-4 py-2 text-xs font-bold text-[#0B2E22] transition hover:bg-[#0B2E22] hover:text-[#E1FF04]"
              >
                <Camera className="h-3.5 w-3.5" />
                {t("scanner.btnScan")}
              </button>

              {shareUrl && (
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#0B2E22]/15 bg-white px-4 py-2 text-xs font-bold text-[#0B2E22] transition hover:bg-[#0B2E22] hover:text-[#E1FF04]"
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#15803D]" />
                      {t("common.copied")}
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      {t("verifyPage.copyLink")}
                    </>
                  )}
                </button>
              )}

              <Link
                href="/"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0B2E22] px-4 py-2 text-xs font-extrabold text-[#E1FF04] transition hover:bg-[#144333]"
              >
                {t("verifyPage.portalBtn")}
              </Link>
            </div>
          </>
        )}
      </main>

      {/* Subtle Honest Civic Footer */}
      <footer className="border-t border-[#0B2E22]/8 bg-white/70 px-4 py-3 text-center text-[11px] font-medium text-[#0B2E22]/55">
        {t("verifyPage.footerNote")}
      </footer>

      <CameraQrScanner
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={handleScannedQr}
      />

      <PrintableCertificate
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        proof={proof}
        verdictTone={verdict?.tone ?? "emerald"}
        holderToken={activeHolderToken || undefined}
      />
    </div>
  );
}

export default function VerifyPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F1F2EE] text-sm font-bold text-[#0B2E22]/65">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#0B2E22]" />
          Loading verification portal…
        </div>
      }
    >
      <VerifyPageContent />
    </Suspense>
  );
}
