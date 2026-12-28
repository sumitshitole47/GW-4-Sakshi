"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowUpRight,
  CheckCircle2,
  EyeOff,
  Flame,
  Gauge,
  Globe2,
  Loader2,
  Lock,
  QrCode,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  WifiOff,
  Zap,
} from "lucide-react";
import {
  getFederationStatus,
  getRecords,
  restoreRedTeamState,
  runRedTeamAttack,
  verifyOnline,
  type FederationStatusResponse,
  type HealthResponse,
  type RecordSummary,
  type RedTeamAttackResponse,
} from "@/lib/api";
import { useDeptLabel, useI18n } from "@/lib/i18n";
import { MagneticButton } from "@/components/motion/MagneticButton";
import { SpotlightBentoCard } from "@/components/motion/SpotlightBentoCard";
import {
  SakshiWitnessVisual,
  type WitnessStatus,
} from "@/components/motion/SakshiWitnessVisual";
import { KineticHeadline } from "@/components/motion/KineticHeadline";
import { ScrollCryptoTimeline } from "@/components/motion/ScrollCryptoTimeline";

export type ShowcaseTabTarget =
  | "showcase"
  | "citizen"
  | "gossip"
  | "console"
  | "monitor"
  | "redteam";

export interface BentoShowcaseProps {
  health: HealthResponse | null;
  healthOffline: boolean;
  onNavigate: (
    tab: ShowcaseTabTarget,
    record?: { recordId: string; dept: string }
  ) => void;
  onHealthChanged: () => void;
}

interface QuickCheckResult {
  recordId: string;
  valid: boolean;
  ms: number;
  version: number;
}

function shortHash(hex: string | null | undefined, head = 8, tail = 6): string {
  if (!hex) return "—";
  if (hex.length <= head + tail + 2) return hex;
  return `${hex.slice(0, head)}…${hex.slice(-tail)}`;
}

function RecordPeekRow({
  rec,
  checking,
  result,
  onQuickCheck,
  onOpenFull,
  openLabel,
}: {
  rec: RecordSummary;
  checking: boolean;
  result: QuickCheckResult | null;
  onQuickCheck: (rec: RecordSummary) => void;
  onOpenFull: (rec: RecordSummary) => void;
  openLabel: string;
}) {
  const deptLabel = useDeptLabel(rec.dept);
  return (
    <div className="group/row flex items-center justify-between gap-3 rounded-2xl border border-[rgba(11,46,34,0.08)] bg-[#F1F2EE]/75 px-3.5 py-2.5 transition-colors hover:border-[#0B2E22]/25 hover:bg-[#F1F2EE]">
      <button
        type="button"
        onClick={() => onQuickCheck(rec)}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
      >
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
            result
              ? result.valid
                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                : "border-[#FF3B30]/40 bg-[#FF3B30]/10 text-[#FF3B30]"
              : "border-[rgba(11,46,34,0.1)] bg-white text-[#0B2E22]"
          }`}
        >
          {checking ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#0B2E22]" />
          ) : result ? (
            result.valid ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : (
              <ShieldAlert className="h-4 w-4" />
            )
          ) : (
            <ShieldCheck className="h-4 w-4" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate font-mono text-xs font-bold text-[#0B2E22]">
              {rec.record_id}
            </span>
            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#0B2E22]/70 ring-1 ring-[rgba(11,46,34,0.08)]">
              {deptLabel}
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-[#0B2E22]/55">
            <span>v{rec.latest_version}</span>
            <span>·</span>
            <span>#{rec.leaf_index}</span>
            {result && (
              <span
                className={`ml-1 rounded-full px-1.5 py-0.5 font-bold ${
                  result.valid
                    ? "bg-[#E1FF04] text-[#0B2E22]"
                    : "bg-[#FF3B30] text-white"
                }`}
              >
                {result.valid ? `VERIFIED · ${result.ms.toFixed(0)}ms` : "ALERT"}
              </span>
            )}
          </div>
        </div>
      </button>

      <button
        type="button"
        onClick={() => onOpenFull(rec)}
        aria-label={`${openLabel}: ${rec.record_id}`}
        className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[rgba(11,46,34,0.12)] bg-white text-[#0B2E22] transition hover:border-[#0B2E22] hover:bg-[#0B2E22] hover:text-[#E1FF04]"
      >
        <ArrowUpRight className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function BentoShowcase({
  health,
  healthOffline,
  onNavigate,
  onHealthChanged,
}: BentoShowcaseProps) {
  const { t } = useI18n();

  const [records, setRecords] = useState<RecordSummary[]>([]);
  const [fed, setFed] = useState<FederationStatusResponse | null>(null);
  const [loadingData, setLoadingData] = useState(true);

  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [quickResults, setQuickResults] = useState<Record<string, QuickCheckResult>>({});

  const [hackBusy, setHackBusy] = useState(false);
  const [hackState, setHackState] = useState<RedTeamAttackResponse | null>(null);
  const [hackError, setHackError] = useState<string | null>(null);

  const [vaultSplit, setVaultSplit] = useState(false);

  const loadLiveData = useCallback(async () => {
    try {
      const [recRes, fedRes] = await Promise.all([
        getRecords().catch(() => null),
        getFederationStatus().catch(() => null),
      ]);
      if (recRes) setRecords(recRes.records);
      if (fedRes) setFed(fedRes);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    void loadLiveData();
  }, [loadLiveData]);

  const mhOrigin = health?.primary_origin ?? "sakshi.in/mh-revenue";
  const mhRecords = useMemo(
    () => records.filter((r) => r.origin === mhOrigin),
    [records, mhOrigin]
  );

  // Pick 3 diverse flagship records (7/12 Land, RTI Reply, Municipal Cert)
  const peekRecords = useMemo(() => {
    const pickByDept = (dept: string) =>
      mhRecords.find((r) => r.dept === dept && r.status !== "REVOKED");
    const chosen: RecordSummary[] = [];
    const seen = new Set<string>();
    for (const d of ["REV-LAND", "RTI-REPLY", "MUN-CERT", "PWD-TENDER", "TENDER-PWD"]) {
      const found = pickByDept(d);
      if (found && !seen.has(found.record_id)) {
        chosen.push(found);
        seen.add(found.record_id);
      }
      if (chosen.length === 3) break;
    }
    for (const r of mhRecords) {
      if (chosen.length === 3) break;
      if (!seen.has(r.record_id)) {
        chosen.push(r);
        seen.add(r.record_id);
      }
    }
    return chosen;
  }, [mhRecords]);

  const isAlert =
    hackState !== null ||
    (health !== null && (health.monitor_status === "ALERT" || health.monitor_alerts > 0));

  const witnessStatus: WitnessStatus = isAlert
    ? "TAMPER_ALERT"
    : checkingId !== null || hackBusy
      ? "VERIFYING"
      : "HEALTHY";

  const handleQuickCheck = async (rec: RecordSummary) => {
    setCheckingId(rec.record_id);
    const t0 = performance.now();
    try {
      const res = await verifyOnline({
        record_id: rec.record_id,
        dept: rec.dept,
        version: rec.latest_version,
      });
      const elapsed = performance.now() - t0;
      setQuickResults((prev) => ({
        ...prev,
        [rec.record_id]: {
          recordId: rec.record_id,
          valid: res.valid,
          ms: elapsed,
          version: res.version,
        },
      }));
    } catch {
      const elapsed = performance.now() - t0;
      setQuickResults((prev) => ({
        ...prev,
        [rec.record_id]: {
          recordId: rec.record_id,
          valid: false,
          ms: elapsed,
          version: rec.latest_version,
        },
      }));
    } finally {
      setCheckingId(null);
    }
  };

  const handleTamperPreview = async () => {
    setHackBusy(true);
    setHackError(null);
    try {
      const targetId = peekRecords[0]?.record_id;
      const res = await runRedTeamAttack("split_view_fork", targetId);
      setHackState(res);
      onHealthChanged();
      await loadLiveData();
    } catch (err) {
      setHackError(err instanceof Error ? err.message : "Backend offline");
    } finally {
      setHackBusy(false);
    }
  };

  const handleRestorePreview = async () => {
    setHackBusy(true);
    setHackError(null);
    try {
      const dbAlertActive =
        health !== null && (health.monitor_status === "ALERT" || health.monitor_alerts > 0);
      if (dbAlertActive) {
        await restoreRedTeamState();
      }
      setHackState(null);
      setQuickResults({});
      onHealthChanged();
      await loadLiveData();
    } catch (err) {
      setHackError(
        err instanceof Error
          ? err.message
          : "Chief Admin sign-in required in Attack Lab to restore the database."
      );
    } finally {
      setHackBusy(false);
    }
  };

  const liveQrPayload = fed?.mh?.checkpoint?.qr_payload ?? "";
  const liveQrBytes = fed?.mh?.checkpoint?.compact_bytes ?? 142;

  const mhCount = health?.log_size ?? fed?.mh?.size ?? 10;
  const kaCount = health?.ka_log_size ?? fed?.ka?.size ?? 3;
  const anchorCount = health?.federation_anchors ?? fed?.anchor_count ?? 1;

  const cyclingPhrases = [
    t("showcase.phrase1"),
    t("showcase.phrase2"),
    t("showcase.phrase3"),
    t("showcase.phrase4"),
  ];

  return (
    <div className="mx-auto w-full max-w-[1380px] px-4 pt-6 pb-16 sm:px-6 lg:px-8">
      {/* ================================================================ */}
      {/* HERO STAGE (Above the fold at 1440×900)                          */}
      {/* ================================================================ */}
      <section className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12 lg:gap-8">
        {/* Left 60% Editorial Copy */}
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="flex flex-col items-start lg:col-span-7"
        >
          {/* Compact Live Status Badge */}
          <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-[rgba(11,46,34,0.12)] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0B2E22] shadow-[0_6px_18px_-10px_rgba(11,46,34,0.15)]">
            <span
              className={`h-2 w-2 rounded-full ${
                healthOffline
                  ? "bg-amber-500"
                  : isAlert
                    ? "animate-pulse bg-[#FF3B30]"
                    : "bg-emerald-500"
              }`}
            />
            <span>
              {healthOffline
                ? t("showcase.badgeOffline")
                : t("showcase.badgeLive", { mh: mhCount, ka: kaCount })}
            </span>
          </div>

          {/* Editorial Cycling Headline */}
          <div className="mt-5">
            <KineticHeadline
              prefix={t("showcase.heroPrefix")}
              phrases={cyclingPhrases}
            />
          </div>

          {/* 1-Sentence Human Explanation */}
          <p className="mt-5 max-w-xl text-base leading-relaxed font-medium text-[#0B2E22]/75 sm:text-lg">
            {t("showcase.heroSubtitle")}
          </p>

          {/* 2 Magnetic CTAs */}
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <MagneticButton
              variant="dark"
              size="lg"
              onClick={() => onNavigate("citizen")}
            >
              {t("showcase.ctaVerify")}
            </MagneticButton>

            <MagneticButton
              variant="white"
              size="lg"
              icon={<Zap className="h-3.5 w-3.5" />}
              onClick={() => onNavigate("redteam")}
            >
              {t("showcase.ctaHack")}
            </MagneticButton>
          </div>

          {/* Quiet Proof Metrics Strip */}
          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[rgba(11,46,34,0.09)] pt-4 font-mono text-xs text-[#0B2E22]/65">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
              RFC 6962 / 9162
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-[#0B2E22]" />
              Ed25519 + Web Crypto
            </span>
            <span className="inline-flex items-center gap-1.5">
              <EyeOff className="h-3.5 w-3.5 text-[#0B2E22]" />
              0B PII in Public Log
            </span>
          </div>
        </motion.div>

        {/* Right 40% Floating Deep-Forest Witness Stage Card */}
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 18 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.52, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          className="relative lg:col-span-5"
        >
          <div className="sakshi-dot-grid-dark relative flex h-[400px] w-full flex-col justify-between overflow-hidden rounded-[32px] border border-white/10 bg-[#0B2E22] p-5 text-white shadow-[0_32px_70px_-28px_rgba(11,46,34,0.58)] sm:h-[430px]">
            {/* Ambient Stage Visual */}
            <div className="relative flex-1">
              <SakshiWitnessVisual status={witnessStatus} logSize={mhCount} />
            </div>

            {/* Live Floating Chips Reacting to /api/health */}
            <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
              <div className="inline-flex items-center gap-2 rounded-full bg-white/8 px-3 py-1.5 font-mono text-[11px] backdrop-blur-md">
                <span className="text-white/60">MH</span>
                <span className="font-bold text-[#E1FF04]">{mhCount}</span>
                <span className="text-white/30">·</span>
                <span className="text-white/60">KA</span>
                <span className="font-bold text-[#14C8FF]">{kaCount}</span>
              </div>

              <button
                type="button"
                onClick={() => onNavigate("monitor")}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-[11px] font-bold transition ${
                  isAlert
                    ? "bg-[#FF3B30] text-white"
                    : "bg-[#E1FF04] text-[#0B2E22] hover:bg-white"
                }`}
              >
                {isAlert ? (
                  <>
                    <ShieldAlert className="h-3.5 w-3.5" />
                    ALERT: {health?.monitor_alerts ?? 1}
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {t("showcase.stageHealthy")}
                  </>
                )}
              </button>
            </div>
          </div>
        </motion.div>
      </section>

      {/* ================================================================ */}
      {/* ASYMMETRIC LIVE BENTO GRID (6 Cards — Wired to Live Backend)     */}
      {/* ================================================================ */}
      <section className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-12">
        {/* TILE 1: Wide White — Instant Live Record Peek (col-span-7) */}
        <SpotlightBentoCard
          variant="light"
          spotlightTone="lime"
          expandLabel={t("showcase.tile1Cta")}
          onExpand={() => onNavigate("citizen")}
          className="md:col-span-7"
          contentClassName="flex flex-col justify-between p-6 sm:p-7"
        >
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#E1FF04] px-3 py-1 font-mono text-[10px] font-bold tracking-wider text-[#0B2E22] uppercase">
              <Sparkles className="h-3 w-3" />
              {t("showcase.tile1Eyebrow")}
            </div>
            <h2 className="mt-3 pr-12 font-display text-2xl font-extrabold tracking-[-0.03em] text-[#0B2E22]">
              {t("showcase.tile1Title")}
            </h2>
            <p className="mt-1 text-sm text-[#0B2E22]/68">
              {t("showcase.tile1Desc")}
            </p>
          </div>

          <div className="mt-5 space-y-2.5">
            {loadingData ? (
              <div className="flex items-center gap-2 rounded-2xl bg-[#F1F2EE] p-4 text-xs text-[#0B2E22]/60">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("common.loading")}
              </div>
            ) : peekRecords.length > 0 ? (
              peekRecords.map((rec) => (
                <RecordPeekRow
                  key={`${rec.origin}-${rec.dept}-${rec.record_id}`}
                  rec={rec}
                  checking={checkingId === rec.record_id}
                  result={quickResults[rec.record_id] ?? null}
                  onQuickCheck={handleQuickCheck}
                  onOpenFull={(r) =>
                    onNavigate("citizen", { recordId: r.record_id, dept: r.dept })
                  }
                  openLabel={t("showcase.tile1Cta")}
                />
              ))
            ) : (
              <div className="flex items-center gap-2 rounded-2xl border border-amber-300/60 bg-amber-50 p-4 text-xs text-amber-900">
                <WifiOff className="h-4 w-4 shrink-0" />
                <span>{t("showcase.backendHint")}</span>
              </div>
            )}
          </div>

          <div className="mt-5 flex items-center justify-between pt-1">
            <span className="font-mono text-[11px] text-[#0B2E22]/50">
              {t("showcase.tile1Foot")}
            </span>
            <button
              type="button"
              onClick={() => onNavigate("citizen")}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-bold text-[#0B2E22] underline-offset-4 hover:underline"
            >
              {t("showcase.tile1Cta")}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </SpotlightBentoCard>

        {/* TILE 2: Tall Dark — 1-Click Live Insider Hack Preview (col-span-5) */}
        <SpotlightBentoCard
          variant="dark"
          spotlightTone="crimson"
          expandLabel={t("showcase.tile2Cta")}
          onExpand={() => onNavigate("redteam")}
          className="md:col-span-5"
          contentClassName="flex flex-col justify-between p-6 sm:p-7"
        >
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#FF3B30]/45 bg-[#FF3B30]/18 px-3 py-1 font-mono text-[10px] font-bold tracking-wider text-[#FF7A73] uppercase">
              <Flame className="h-3 w-3" />
              {t("showcase.tile2Eyebrow")}
            </div>
            <h2 className="mt-3 pr-12 font-display text-2xl font-extrabold tracking-[-0.03em] text-white">
              {t("showcase.tile2Title")}
            </h2>
            <p className="mt-1 text-sm text-white/70">
              {t("showcase.tile2Desc")}
            </p>
          </div>

          {/* Live Toggle Panel */}
          <div className="my-5 space-y-3 rounded-2xl border border-white/10 bg-[#082118] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold text-white/60">
                {t("redteam.naiveLabel")}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                  hackState
                    ? "bg-amber-400/20 text-amber-300"
                    : "bg-white/10 text-white/60"
                }`}
              >
                {hackState ? "FOOLED" : "WAITING"}
              </span>
            </div>

            <div className="h-px bg-white/10" />

            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold text-white/85">
                {t("redteam.sakshiLabel")}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                  hackState || isAlert
                    ? "bg-[#FF3B30] text-white"
                    : "bg-[#E1FF04] text-[#0B2E22]"
                }`}
              >
                {hackState || isAlert ? (
                  <>
                    <ShieldAlert className="h-3 w-3" />
                    CAUGHT
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-3 w-3" />
                    GUARDING
                  </>
                )}
              </span>
            </div>

            <AnimatePresence mode="wait">
              {hackState ? (
                <motion.p
                  key="hack-msg"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  className="rounded-xl bg-[#FF3B30]/15 px-3 py-2 text-xs leading-relaxed text-[#FFD1CE]"
                >
                  {hackState.sakshi_verdict.alert ?? "Tamper detected"}:{" "}
                  {hackState.sakshi_verdict.explanation ?? hackState.description}
                </motion.p>
              ) : hackError ? (
                <p className="text-xs text-amber-300">{hackError}</p>
              ) : null}
            </AnimatePresence>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!hackState && !isAlert ? (
              <button
                type="button"
                disabled={hackBusy}
                onClick={() => void handleTamperPreview()}
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#FF3B30] px-4 py-2.5 text-xs font-bold text-white shadow-[0_10px_24px_-10px_rgba(255,59,48,0.8)] transition hover:bg-[#ff5147] disabled:opacity-60"
              >
                {hackBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Flame className="h-3.5 w-3.5" />
                )}
                {t("showcase.tile2TamperBtn")}
              </button>
            ) : (
              <button
                type="button"
                disabled={hackBusy}
                onClick={() => void handleRestorePreview()}
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#E1FF04] px-4 py-2.5 text-xs font-bold text-[#0B2E22] transition hover:bg-white disabled:opacity-60"
              >
                {hackBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                {t("showcase.tile2RestoreBtn")}
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigate("redteam")}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-white/15 bg-white/8 px-3.5 py-2.5 text-xs font-bold text-white transition hover:bg-white/16"
            >
              {t("showcase.tile2Cta")}
            </button>
          </div>
        </SpotlightBentoCard>

        {/* TILE 3: Medium White — Offline QR-Gossip Catcher (col-span-4) */}
        <SpotlightBentoCard
          variant="light"
          spotlightTone="lime"
          expandLabel={t("showcase.tile3Cta")}
          onExpand={() => onNavigate("gossip")}
          className="md:col-span-4"
          contentClassName="flex flex-col justify-between p-6"
        >
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#E1FF04] px-2.5 py-1 font-mono text-[10px] font-bold text-[#0B2E22]">
              <QrCode className="h-3 w-3" />
              {liveQrBytes}B LIVE QR
            </div>
            <h3 className="mt-3 pr-10 font-display text-xl font-extrabold tracking-[-0.03em] text-[#0B2E22]">
              {t("showcase.tile3Title")}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[#0B2E22]/68">
              {t("showcase.tile3Desc")}
            </p>
          </div>

          <div className="my-5 flex items-center justify-between gap-2 rounded-2xl border border-[rgba(11,46,34,0.08)] bg-[#F1F2EE] p-4">
            <div className="flex flex-col items-center">
              <div className="flex h-11 w-9 items-center justify-center rounded-xl border border-[#0B2E22]/15 bg-white shadow-xs">
                <Smartphone className="h-4 w-4 text-[#0B2E22]" />
              </div>
              <span className="mt-1 font-mono text-[9px] font-bold text-[#0B2E22]/60">A</span>
            </div>

            <div className="relative flex flex-1 flex-col items-center">
              <div className="rounded-xl border border-[rgba(11,46,34,0.1)] bg-white p-2 shadow-sm">
                {liveQrPayload ? (
                  <QRCodeSVG
                    value={liveQrPayload}
                    size={72}
                    fgColor="#0B2E22"
                    bgColor="#FFFFFF"
                    level="M"
                  />
                ) : (
                  <QrCode className="h-[72px] w-[72px] text-[#0B2E22]/30" />
                )}
              </div>
              <motion.div
                animate={{ x: ["-45%", "45%", "-45%"] }}
                transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
                className="mt-2 h-1 w-10 rounded-full bg-[#E1FF04] ring-1 ring-[#0B2E22]/20"
              />
            </div>

            <div className="flex flex-col items-center">
              <div className="flex h-11 w-9 items-center justify-center rounded-xl border border-[#0B2E22]/15 bg-[#0B2E22] shadow-xs">
                <Smartphone className="h-4 w-4 text-[#E1FF04]" />
              </div>
              <span className="mt-1 font-mono text-[9px] font-bold text-[#0B2E22]/60">B</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate("gossip")}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-[#0B2E22] hover:underline underline-offset-4"
          >
            {t("showcase.tile3Cta")}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </SpotlightBentoCard>

        {/* TILE 4: Medium White — Zero-PII & DPDP Privacy Vault (col-span-4) */}
        <SpotlightBentoCard
          variant="light"
          spotlightTone="cyan"
          expandLabel={t("showcase.tile4Cta")}
          onExpand={() => onNavigate("citizen")}
          className="md:col-span-4"
          contentClassName="flex flex-col justify-between p-6"
        >
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#14C8FF]/16 px-2.5 py-1 font-mono text-[10px] font-bold text-[#076B8A]">
              <EyeOff className="h-3 w-3" />
              DPDP PRIVACY
            </div>
            <h3 className="mt-3 pr-10 font-display text-xl font-extrabold tracking-[-0.03em] text-[#0B2E22]">
              {t("showcase.tile4Title")}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[#0B2E22]/68">
              {t("showcase.tile4Desc")}
            </p>
          </div>

          {/* Interactive Hover-to-Separate Layer Stack */}
          <div
            onMouseEnter={() => setVaultSplit(true)}
            onMouseLeave={() => setVaultSplit(false)}
            onClick={() => setVaultSplit((v) => !v)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setVaultSplit((v) => !v);
              }
            }}
            className="relative my-5 cursor-pointer space-y-2 rounded-2xl border border-[rgba(11,46,34,0.08)] bg-[#F1F2EE] p-3.5"
          >
            <motion.div
              animate={{ y: vaultSplit ? -4 : 0, scale: vaultSplit ? 1.01 : 1 }}
              transition={{ type: "spring", stiffness: 300, damping: 24 }}
              className="flex items-center justify-between rounded-xl border border-amber-300/60 bg-white px-3 py-2.5 shadow-xs"
            >
              <div className="flex items-center gap-2">
                <Lock className="h-3.5 w-3.5 text-amber-700" />
                <span className="text-[11px] font-bold text-[#0B2E22]">
                  {t("showcase.tile4Vault")}
                </span>
              </div>
              <span
                className={`font-mono text-[10px] transition-all duration-300 ${
                  vaultSplit ? "blur-xs text-[#0B2E22]/40" : "text-[#0B2E22]/75"
                }`}
              >
                R. Patil · 7/12
              </span>
            </motion.div>

            <motion.div
              animate={{ y: vaultSplit ? 4 : 0, scale: vaultSplit ? 1.01 : 1 }}
              transition={{ type: "spring", stiffness: 300, damping: 24 }}
              className="flex items-center justify-between rounded-xl border border-[#14C8FF]/45 bg-[#0B2E22] px-3 py-2.5 text-white shadow-sm"
            >
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-3.5 w-3.5 text-[#14C8FF]" />
                <span className="text-[11px] font-bold">
                  {t("showcase.tile4Public")}
                </span>
              </div>
              <span className="font-mono text-[10px] text-[#E1FF04]">
                {shortHash(health?.mh_root_hex ?? "a9f3e211b800c4d9", 6, 4)}
              </span>
            </motion.div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate("citizen")}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-[#0B2E22] hover:underline underline-offset-4"
          >
            {t("showcase.tile4Cta")}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </SpotlightBentoCard>

        {/* TILE 5: Medium Dark — 1,00,000-Record Speed Proof (col-span-4) */}
        <SpotlightBentoCard
          variant="dark"
          spotlightTone="cyan"
          expandLabel={t("showcase.tile5Cta")}
          onExpand={() => onNavigate("redteam")}
          className="md:col-span-4"
          contentClassName="flex flex-col justify-between p-6"
        >
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#14C8FF]/18 px-2.5 py-1 font-mono text-[10px] font-bold text-[#14C8FF]">
              <Gauge className="h-3 w-3" />
              O(log N) PROOF
            </div>
            <h3 className="mt-3 pr-10 font-display text-xl font-extrabold tracking-[-0.03em] text-white">
              {t("showcase.tile5Title")}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-white/68">
              {t("showcase.tile5Desc")}
            </p>
          </div>

          <div className="my-5 rounded-2xl border border-white/10 bg-[#082118] p-4">
            <div className="flex items-baseline justify-between">
              <span className="font-display text-3xl font-extrabold tracking-tight text-[#E1FF04]">
                &lt;0.5 ms
              </span>
              <span className="font-mono text-[10px] text-[#14C8FF]">
                vs 2,000 ms
              </span>
            </div>
            <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-white/10">
              <motion.div
                initial={{ width: "0%" }}
                whileInView={{ width: "12%" }}
                viewport={{ once: true }}
                transition={{ duration: 0.9, ease: "easeOut" }}
                className="h-full rounded-full bg-gradient-to-r from-[#14C8FF] to-[#E1FF04]"
              />
            </div>
            <div className="mt-3 flex items-center justify-between font-mono text-[10px] text-white/65">
              <span>17 checks</span>
              <span>·</span>
              <span>544 Bytes</span>
              <span>·</span>
              <span className="text-[#E1FF04]">1,00,000 recs</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate("redteam")}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-[#E1FF04] hover:underline underline-offset-4"
          >
            {t("showcase.tile5Cta")}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </SpotlightBentoCard>

        {/* TILE 6: Full-Width Bridge — MH ↔ KA Federation (col-span-12) */}
        <SpotlightBentoCard
          variant="stone"
          spotlightTone="cyan"
          expandLabel={t("showcase.tile6Cta")}
          onExpand={() => onNavigate("monitor")}
          className="md:col-span-12"
          contentClassName="p-6 sm:p-7"
        >
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-sm">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 font-mono text-[10px] font-bold text-[#0B2E22] ring-1 ring-[rgba(11,46,34,0.1)]">
                <Globe2 className="h-3 w-3 text-[#0B2E22]" />
                {t("showcase.tile6Eyebrow", { count: anchorCount })}
              </div>
              <h3 className="mt-2.5 font-display text-2xl font-extrabold tracking-[-0.03em] text-[#0B2E22]">
                {t("showcase.tile6Title")}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#0B2E22]/70">
                {t("showcase.tile6Desc")}
              </p>
            </div>

            {/* Live Animated SVG Bridge */}
            <div className="flex flex-1 flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-center lg:px-4">
              {/* MH Node */}
              <div className="min-w-[190px] rounded-2xl border border-[rgba(11,46,34,0.1)] bg-white p-3.5 shadow-xs">
                <div className="flex items-center justify-between font-mono text-[10px] font-bold text-[#0B2E22]/60">
                  <span>MAHARASHTRA</span>
                  <span className="rounded-full bg-[#E1FF04] px-2 py-0.5 text-[#0B2E22]">
                    {mhCount} leaves
                  </span>
                </div>
                <div className="mt-1 font-mono text-xs font-bold text-[#0B2E22]">
                  {mhOrigin}
                </div>
                <div className="mt-1 font-mono text-[10px] text-[#0B2E22]/55">
                  {shortHash(health?.mh_root_hex ?? fed?.mh?.checkpoint?.root_hex)}
                </div>
              </div>

              {/* Flowing Cyan/Lime SVG Connector */}
              <div className="relative flex min-w-[96px] flex-1 items-center justify-center py-2 sm:py-0">
                <svg viewBox="0 0 180 28" className="h-7 w-full max-w-[210px] overflow-visible">
                  <line
                    x1="4"
                    y1="14"
                    x2="176"
                    y2="14"
                    stroke="rgba(11,46,34,0.18)"
                    strokeWidth="2.5"
                    strokeDasharray="6 6"
                  />
                  <motion.line
                    x1="4"
                    y1="14"
                    x2="176"
                    y2="14"
                    stroke="#14C8FF"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    initial={{ pathLength: 0.25, pathOffset: 0 }}
                    animate={{ pathOffset: [0, 1] }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: "linear" }}
                  />
                  <circle cx="8" cy="14" r="4.5" fill="#0B2E22" />
                  <circle cx="172" cy="14" r="4.5" fill="#0B2E22" />
                </svg>
              </div>

              {/* KA Node */}
              <div className="min-w-[190px] rounded-2xl border border-white/10 bg-[#0B2E22] p-3.5 text-white shadow-sm">
                <div className="flex items-center justify-between font-mono text-[10px] font-bold text-white/60">
                  <span>KARNATAKA</span>
                  <span className="rounded-full bg-[#14C8FF]/20 px-2 py-0.5 text-[#14C8FF]">
                    {kaCount} leaves
                  </span>
                </div>
                <div className="mt-1 font-mono text-xs font-bold text-white">
                  {health?.peer_origin ?? "sakshi.in/ka-revenue"}
                </div>
                <div className="mt-1 font-mono text-[10px] text-[#E1FF04]/85">
                  {shortHash(health?.ka_root_hex ?? fed?.ka?.checkpoint?.root_hex)}
                </div>
              </div>
            </div>

            <div className="shrink-0">
              <MagneticButton
                variant="dark"
                size="md"
                onClick={() => onNavigate("monitor")}
              >
                {t("showcase.tile6Cta")}
              </MagneticButton>
            </div>
          </div>
        </SpotlightBentoCard>
      </section>

      {/* ================================================================ */}
      {/* SCROLL-TRIGGERED CRYPTOGRAPHIC STORY (4 Interactive Beats)       */}
      {/* ================================================================ */}
      <ScrollCryptoTimeline />

      {/* Minimal Editorial Footer */}
      <footer className="mt-14 flex flex-col items-start justify-between gap-4 border-t border-[rgba(11,46,34,0.1)] pt-6 text-xs text-[#0B2E22]/60 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2 font-semibold text-[#0B2E22]">
          <ShieldCheck className="h-4 w-4 text-emerald-700" />
          <span>SAKSHI · साक्षी — {t("brand.tagline")}</span>
        </div>
        <p className="max-w-xl text-left sm:text-right">
          {t("guide.disclaimer")}
        </p>
      </footer>
    </div>
  );
}
