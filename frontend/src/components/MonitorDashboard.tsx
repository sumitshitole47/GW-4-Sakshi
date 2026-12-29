"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  GitBranch,
  KeyRound,
  Landmark,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import {
  WATCHDOG_BASE_URL,
  anchorFederation,
  getFederationStatus,
  getFriendlyErrorMessage,
  getKeys,
  getMonitorStatus,
  getWatchdogStatus,
  pollWatchdog,
  runMonitorAudit,
  type FederationAnchorItem,
  type FederationAnchorResponse,
  type FederationDirection,
  type FederationNodeStatus,
  type FederationStatusResponse,
  type MonitorAlert,
  type MonitorStatusResponse,
  type WatchdogStatusResponse,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { MerkleTreeViz } from "./MerkleTreeViz";
import { TrustAnchorBadge } from "./TrustAnchorBadge";
import { MagneticButton } from "./motion/MagneticButton";

export interface MonitorDashboardProps {
  onDataChanged?: () => void;
}

function truncateHash(hash: string | null | undefined, head = 10, tail = 8): string {
  if (!hash) return "—";
  if (hash.length <= head + tail + 3) return hash;
  return `${hash.slice(0, head)}…${hash.slice(-tail)}`;
}

function formatTimestamp(ts: number | null | undefined): string {
  if (ts === null || ts === undefined || !Number.isFinite(ts) || ts <= 0) return "—";
  const ms = ts < 1e12 ? ts * 1000 : ts;
  try {
    return new Date(ms).toLocaleString("en-IN", {
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(ts);
  }
}

function CopyHashButton({
  value,
  label,
  dark = false,
}: {
  value: string | null | undefined;
  label?: string;
  dark?: boolean;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  }, [value]);

  if (!value) return null;

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      title={copied ? t("common.copied") : (label ?? t("common.copy"))}
      className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold transition ${
        dark
          ? "border-white/15 bg-white/10 text-white hover:bg-[#E1FF04] hover:text-[#0B2E22]"
          : "border-[#0B2E22]/12 bg-white text-[#0B2E22]/65 hover:bg-[#0B2E22] hover:text-[#E1FF04]"
      }`}
    >
      {copied ? <Check className="h-2.5 w-2.5" /> : <Copy className="h-2.5 w-2.5" />}
    </button>
  );
}

function BridgeNodeCard({
  node,
  label,
  roleTag,
  highlight,
}: {
  node: FederationNodeStatus;
  label: string;
  roleTag: string;
  highlight: "forest" | "cyan";
}) {
  const { t } = useI18n();
  return (
    <div className="min-w-0 flex-1 rounded-[22px] border border-[#0B2E22]/10 bg-[#FAF9F6] p-4">
      <div className="flex items-center justify-between gap-2">
        <div
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
            highlight === "forest"
              ? "bg-[#0B2E22] text-[#E1FF04]"
              : "bg-[#14C8FF]/20 text-[#0B2E22]"
          }`}
        >
          <Landmark className="h-4 w-4" />
        </div>
        <span className="shrink-0 rounded-full border border-[#0B2E22]/12 bg-white px-2.5 py-0.5 font-mono text-[9.5px] font-extrabold uppercase tracking-wide text-[#0B2E22]/70">
          {roleTag}
        </span>
      </div>

      <div className="mt-2.5 min-w-0">
        <h4 className="font-display text-sm font-extrabold leading-tight text-[#0B2E22]">
          {label}
        </h4>
        <code className="mt-0.5 block break-all font-mono text-[10px] font-semibold text-[#0B2E22]/55">
          {node.origin}
        </code>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-[#0B2E22]/8 bg-white px-2.5 py-2">
          <div className="text-[9.5px] font-bold uppercase text-[#0B2E22]/50">
            {t("header.logSize")}
          </div>
          <div className="font-mono text-sm font-extrabold text-[#0B2E22]">
            {node.size.toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-[#0B2E22]/8 bg-white px-2.5 py-2">
          <div className="text-[9.5px] font-bold uppercase text-[#0B2E22]/50">
            {t("monitor.cpSize")}
          </div>
          <div className="font-mono text-sm font-extrabold text-[#0B2E22]">
            {node.checkpoint.size.toLocaleString()}
          </div>
        </div>
      </div>

      <div className="mt-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-1.5 rounded-xl border border-[#0B2E22]/8 bg-white px-2.5 py-1.5">
          <span className="text-[10px] font-bold text-[#0B2E22]/55">
            {t("monitor.rootShort")}
          </span>
          <div className="flex min-w-0 items-center gap-1">
            <code className="truncate font-mono text-[10px] font-bold text-[#0B2E22]">
              {truncateHash(node.checkpoint.root_hex, 8, 6)}
            </code>
            <CopyHashButton value={node.checkpoint.root_hex} />
          </div>
        </div>
        <div className="flex items-center justify-between gap-1.5 rounded-xl border border-[#0B2E22]/8 bg-white px-2.5 py-1.5">
          <span className="text-[10px] font-bold text-[#0B2E22]/55">
            {t("monitor.smtShort")}
          </span>
          <div className="flex min-w-0 items-center gap-1">
            <code className="truncate font-mono text-[10px] font-bold text-[#0B2E22]">
              {truncateHash(node.smt_root_hex, 8, 6)}
            </code>
            <CopyHashButton value={node.smt_root_hex} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function MonitorDashboard({ onDataChanged }: MonitorDashboardProps) {
  const { t } = useI18n();

  const [monitor, setMonitor] = useState<MonitorStatusResponse | null>(null);
  const [federation, setFederation] = useState<FederationStatusResponse | null>(null);
  const [logPubKeyHex, setLogPubKeyHex] = useState<string | null>(null);
  const [watchdog, setWatchdog] = useState<WatchdogStatusResponse | null>(null);
  const [watchdogError, setWatchdogError] = useState<string | null>(null);
  const [watchdogPolling, setWatchdogPolling] = useState(false);
  const [nowSec, setNowSec] = useState<number | null>(null);

  useEffect(() => {
    const syncNow = () => setNowSec(Math.floor(Date.now() / 1000));
    const initTimer = window.setTimeout(syncNow, 0);
    const interval = window.setInterval(syncNow, 30000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
    };
  }, []);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [anchoringDir, setAnchoringDir] = useState<FederationDirection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [auditMessage, setAuditMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [lastAnchorReceipt, setLastAnchorReceipt] =
    useState<FederationAnchorResponse | null>(null);

  const loadData = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const [monitorRes, fedRes, keysRes] = await Promise.all([
        getMonitorStatus(),
        getFederationStatus(),
        getKeys().catch(() => null),
      ]);
      setMonitor(monitorRes);
      setFederation(fedRes);
      if (keysRes) {
        const targetEntity = `LOG:${monitorRes.origin}`;
        const activeLogKey =
          keysRes.keys.find((k) => k.entity === targetEntity && k.is_active) ??
          keysRes.keys.find((k) => k.entity === targetEntity);
        setLogPubKeyHex(activeLogKey?.public_key_hex ?? null);
      }
      if (WATCHDOG_BASE_URL) {
        try {
          const wd = await getWatchdogStatus();
          setWatchdog(wd);
          setWatchdogError(null);
        } catch (wdErr) {
          setWatchdog(null);
          setWatchdogError(getFriendlyErrorMessage(wdErr));
        }
      }
    } catch (err) {
      setError(getFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const handlePollWatchdog = useCallback(async () => {
    if (!WATCHDOG_BASE_URL) return;
    setWatchdogPolling(true);
    setWatchdogError(null);
    try {
      await pollWatchdog();
      const updated = await getWatchdogStatus();
      setWatchdog(updated);
    } catch (err) {
      setWatchdogError(getFriendlyErrorMessage(err));
    } finally {
      setWatchdogPolling(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [monitorRes, fedRes, keysRes] = await Promise.all([
          getMonitorStatus(),
          getFederationStatus(),
          getKeys().catch(() => null),
        ]);
        if (!active) return;
        setMonitor(monitorRes);
        setFederation(fedRes);
        if (keysRes) {
          const targetEntity = `LOG:${monitorRes.origin}`;
          const activeLogKey =
            keysRes.keys.find((k) => k.entity === targetEntity && k.is_active) ??
            keysRes.keys.find((k) => k.entity === targetEntity);
          setLogPubKeyHex(activeLogKey?.public_key_hex ?? null);
        }
        if (WATCHDOG_BASE_URL) {
          getWatchdogStatus()
            .then((wd) => {
              if (!active) return;
              setWatchdog(wd);
              setWatchdogError(null);
            })
            .catch((wdErr) => {
              if (!active) return;
              setWatchdog(null);
              setWatchdogError(getFriendlyErrorMessage(wdErr));
            });
        }
        setError(null);
      } catch (err) {
        if (!active) return;
        setError(getFriendlyErrorMessage(err));
      } finally {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleRunAudit = useCallback(async () => {
    setAuditing(true);
    setError(null);
    setAuditMessage(null);
    try {
      const res = await runMonitorAudit();
      setMonitor(res.monitor_status);
      const fedRes = await getFederationStatus().catch(() => null);
      if (fedRes) setFederation(fedRes);
      setAuditMessage({
        ok: res.ok,
        text:
          res.report?.human_explanation ||
          (res.ok
            ? t("monitor.auditPass")
            : t("monitor.auditAlert", { alert: res.report?.alert ?? "" })),
      });
      onDataChanged?.();
    } catch (err) {
      setError(getFriendlyErrorMessage(err));
    } finally {
      setAuditing(false);
    }
  }, [onDataChanged, t]);

  const handleAnchor = useCallback(
    async (direction: FederationDirection) => {
      setAnchoringDir(direction);
      setError(null);
      try {
        const receipt = await anchorFederation(direction);
        setLastAnchorReceipt(receipt);
        const [fedRes, monRes] = await Promise.all([
          getFederationStatus(),
          getMonitorStatus().catch(() => null),
        ]);
        setFederation(fedRes);
        if (monRes) setMonitor(monRes);
        onDataChanged?.();
      } catch (err) {
        setError(getFriendlyErrorMessage(err));
      } finally {
        setAnchoringDir(null);
      }
    },
    [onDataChanged]
  );

  const sortedAlerts = useMemo<MonitorAlert[]>(() => {
    if (!monitor?.alerts?.length) return [];
    return [...monitor.alerts].sort((a, b) => (b.detected_at ?? 0) - (a.detected_at ?? 0));
  }, [monitor]);

  const sortedAnchors = useMemo<FederationAnchorItem[]>(() => {
    if (!federation?.anchors?.length) return [];
    return [...federation.anchors].sort((a, b) => {
      const diff = (b.anchored_at ?? 0) - (a.anchored_at ?? 0);
      return diff !== 0 ? diff : b.id - a.id;
    });
  }, [federation]);

  const isAlert = monitor?.status === "ALERT";

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[#F1F2EE]">
      {/* Compact Top Bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#0B2E22]/8 bg-white px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h2 className="font-display text-base font-extrabold tracking-tight text-[#0B2E22]">
              {t("monitor.title")}
            </h2>
            <p className="text-[11px] text-[#0B2E22]/55">{t("monitor.subtitle")}</p>
          </div>
          {monitor && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[10px] font-extrabold tracking-wide ${
                isAlert
                  ? "animate-pulse bg-[#FF3B30] text-white"
                  : "bg-[#0B2E22] text-[#E1FF04]"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isAlert ? "bg-white" : "animate-pulse bg-[#E1FF04]"
                }`}
              />
              {isAlert ? t("monitor.statusAlert") : t("monitor.statusHealthy")}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          disabled={refreshing || auditing || anchoringDir !== null}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#0B2E22]/15 bg-[#F1F2EE] px-3.5 py-1.5 text-xs font-bold text-[#0B2E22] transition hover:bg-[#0B2E22] hover:text-[#E1FF04] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          {t("common.refresh")}
        </button>
      </header>

      {/* Main 2-Column Bento Layout */}
      <div className="flex-1 overflow-y-auto p-5">
        {error && (
          <div className="mb-4 flex items-center gap-3 rounded-2xl border border-[#FF3B30]/35 bg-[#FFF5F5] px-4 py-3 text-xs text-[#B42318]">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#FF3B30]" />
            <span className="flex-1 font-medium">{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="cursor-pointer font-bold text-[#FF3B30]"
            >
              {t("monitor.dismiss")}
            </button>
          </div>
        )}

        {loading && !monitor && !federation ? (
          <div className="flex items-center justify-center gap-2 rounded-[28px] border border-[#0B2E22]/10 bg-white py-20 text-sm font-medium text-[#0B2E22]/60">
            <Loader2 className="h-5 w-5 animate-spin text-[#0B2E22]" />
            {t("monitor.loadingTelemetry")}
          </div>
        ) : (
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
            {/* LEFT: Deep Forest Command Card */}
            <section className="sakshi-dot-grid-dark relative overflow-hidden rounded-[28px] border border-white/10 bg-[#0B2E22] p-6 text-white shadow-[0_26px_60px_-28px_rgba(11,46,34,0.6)]">
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full blur-3xl ${
                  isAlert ? "bg-[#FF3B30]/30" : "bg-[#E1FF04]/16"
                }`}
              />

              <div className="relative z-10 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/12 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="relative flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10">
                      {!isAlert ? (
                        <>
                          <span className="absolute inset-0 animate-ping rounded-2xl bg-[#E1FF04]/25" />
                          <ShieldCheck className="relative h-5 w-5 text-[#E1FF04]" />
                        </>
                      ) : (
                        <>
                          <span className="absolute inset-0 animate-ping rounded-2xl bg-[#FF3B30]/40" />
                          <ShieldAlert className="relative h-5 w-5 text-[#FF3B30]" />
                        </>
                      )}
                    </div>
                    <div>
                      <h3 className="font-display text-sm font-extrabold text-white">
                        {t("monitor.independentTitle")}
                      </h3>
                      <p className="font-mono text-[10.5px] text-[#14C8FF]">
                        {monitor?.origin ?? "sakshi.in/mh-revenue"}
                      </p>
                    </div>
                  </div>

                  <MagneticButton
                    variant="lime"
                    size="sm"
                    hideIcon
                    disabled={auditing}
                    onClick={() => void handleRunAudit()}
                  >
                    {auditing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Activity className="h-3.5 w-3.5" />
                    )}
                    {auditing ? t("monitor.auditing") : t("monitor.runAudit")}
                  </MagneticButton>
                </div>

                {auditMessage && (
                  <div
                    className={`flex items-start gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-semibold ${
                      auditMessage.ok
                        ? "border-[#E1FF04]/40 bg-[#E1FF04]/12 text-[#E1FF04]"
                        : "border-[#FF3B30]/50 bg-[#FF3B30]/20 text-white"
                    }`}
                  >
                    {auditMessage.ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF6B63]" />
                    )}
                    <span>{auditMessage.text}</span>
                  </div>
                )}

                {monitor && (
                  <>
                    {/* KPI Grid */}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div
                        className={`rounded-2xl border p-3.5 ${
                          isAlert
                            ? "border-[#FF3B30]/50 bg-[#FF3B30]/20"
                            : "border-[#E1FF04]/35 bg-[#E1FF04]/10"
                        }`}
                      >
                        <div className="font-mono text-[9.5px] font-bold uppercase text-white/60">
                          {t("common.status")}
                        </div>
                        <div
                          className={`mt-1 font-display text-sm font-extrabold ${
                            isAlert ? "text-[#FF6B63]" : "text-[#E1FF04]"
                          }`}
                        >
                          {isAlert ? t("header.statusAlert") : t("header.statusHealthy")}
                        </div>
                      </div>

                      <div className="rounded-2xl border border-white/10 bg-white/6 p-3.5">
                        <div className="font-mono text-[9.5px] font-bold uppercase text-white/55">
                          {t("monitor.mirrorDbLabel")}
                        </div>
                        <div className="mt-1 font-mono text-sm font-extrabold text-white">
                          {monitor.mirror_size}/{monitor.db_size}
                        </div>
                      </div>

                      <div className="rounded-2xl border border-white/10 bg-white/6 p-3.5">
                        <div className="font-mono text-[9.5px] font-bold uppercase text-white/55">
                          {t("monitor.auditCount")}
                        </div>
                        <div className="mt-1 font-mono text-sm font-extrabold text-[#14C8FF]">
                          {monitor.audit_count}
                        </div>
                      </div>

                      <div className="rounded-2xl border border-white/10 bg-white/6 p-3.5">
                        <div className="font-mono text-[9.5px] font-bold uppercase text-white/55">
                          {t("monitor.totalAlerts")}
                        </div>
                        <div
                          className={`mt-1 font-mono text-sm font-extrabold ${
                            monitor.total_alerts > 0 ? "text-[#FF6B63]" : "text-white"
                          }`}
                        >
                          {monitor.total_alerts}
                        </div>
                      </div>
                    </div>

                    {/* Accepted Checkpoint */}
                    {monitor.accepted_checkpoint && (
                      <div className="rounded-2xl border border-white/12 bg-[#071F17] p-4">
                        <div className="mb-2.5 flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#E1FF04]">
                            <KeyRound className="h-3.5 w-3.5" />
                            {t("monitor.acceptedCheckpoint")}
                          </span>
                          <span className="font-mono text-[10px] text-white/55">
                            {formatTimestamp(monitor.accepted_checkpoint.ts)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px]">
                          <span className="rounded-full bg-white/10 px-2.5 py-1 text-white">
                            {t("header.logSize")}:{" "}
                            <strong className="text-[#E1FF04]">
                              {monitor.accepted_checkpoint.size}
                            </strong>
                          </span>
                          <span className="rounded-full bg-white/10 px-2.5 py-1 text-white/80">
                            {monitor.accepted_checkpoint.key_id}
                          </span>
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[#14C8FF]">
                            {truncateHash(monitor.accepted_checkpoint.root_hex, 8, 6)}
                            <CopyHashButton dark value={monitor.accepted_checkpoint.root_hex} />
                          </span>
                          <TrustAnchorBadge
                            dark
                            origin={monitor.origin}
                            publicKeyHex={logPubKeyHex}
                          />
                        </div>
                      </div>
                    )}

                    {/* Alert Feed */}
                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <h4 className="font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-white/60">
                          {t("monitor.alertsTitle")}
                        </h4>
                        <span className="font-mono text-[11px] font-bold text-white/60">
                          {sortedAlerts.length}
                        </span>
                      </div>

                      {sortedAlerts.length === 0 ? (
                        <div className="flex items-center gap-3 rounded-2xl border border-[#E1FF04]/30 bg-[#E1FF04]/10 p-4">
                          <CheckCircle2 className="h-5 w-5 shrink-0 text-[#E1FF04]" />
                          <div>
                            <div className="text-xs font-extrabold text-[#E1FF04]">
                              {t("monitor.noAlertsTitle")}
                            </div>
                            <p className="text-[11px] text-white/75">
                              {t("monitor.noAlertsDetail", { count: monitor.audit_count })}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                          {sortedAlerts.map((alert, idx) => (
                            <div
                              key={`${alert.alert}-${alert.detected_at}-${idx}`}
                              className="rounded-2xl border border-[#FF3B30]/45 bg-[#FF3B30]/18 p-3.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1 rounded-full bg-[#FF3B30] px-2.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                  <ShieldAlert className="h-3 w-3" />
                                  {alert.alert}
                                </span>
                                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-white/60">
                                  <Clock className="h-3 w-3" />
                                  {formatTimestamp(alert.detected_at)}
                                </span>
                              </div>
                              <p className="mt-1.5 text-xs text-white/90">
                                {alert.human_explanation}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Tamper Merkle Tree Viz */}
                    {isAlert && monitor.tamper_trace && (
                      <MerkleTreeViz
                        compact
                        trace={monitor.tamper_trace}
                        mode="tamper"
                        title={t("monitor.tamperTitle")}
                        subtitle={t("monitor.tamperSubtitle")}
                        expectedRootHex={monitor.tamper_trace.expected_root_hex}
                        foundRootHex={monitor.tamper_trace.db_root_hex}
                      />
                    )}
                  </>
                )}
              </div>
            </section>

            {/* Independent External Witness Node Card (spans full width on xl) */}
            <section className="rounded-[28px] border border-[#0B2E22]/12 bg-white p-5 shadow-[0_14px_34px_-24px_rgba(11,46,34,0.16)] xl:col-span-2">
              {(() => {
                const activeAlertsCount =
                  watchdog?.active_alert_count ??
                  (watchdog?.active_alerts ? watchdog.active_alerts.length : watchdog?.alert_count ?? 0);
                const historicalAlertsCount =
                  watchdog?.alert_history?.length ??
                  watchdog?.alerts?.length ??
                  watchdog?.alert_count ??
                  0;
                const intervalSec = watchdog?.poll_interval_seconds ?? 300;
                const intervalMin = Math.max(1, Math.round(intervalSec / 60));
                const lastCheckAt = watchdog?.last_check_at ?? null;
                const ageSec =
                  lastCheckAt && Number.isFinite(lastCheckAt) && nowSec !== null
                    ? Math.max(0, nowSec - lastCheckAt)
                    : null;
                const isFresh = ageSec !== null && ageSec <= 2 * intervalSec;
                const ageLabel =
                  ageSec === null
                    ? ""
                    : ageSec < 60
                      ? `${ageSec}s ago`
                      : `${Math.round(ageSec / 60)}m ago`;
                const isWatchdogHealthy = activeAlertsCount === 0;

                return (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                            WATCHDOG_BASE_URL && watchdog
                              ? !isWatchdogHealthy
                                ? "bg-[#FF3B30] text-white"
                                : "bg-[#0B2E22] text-[#E1FF04]"
                              : "bg-[#F1F2EE] text-[#0B2E22]"
                          }`}
                        >
                          {watchdog && !isWatchdogHealthy ? (
                            <ShieldAlert className="h-5 w-5" />
                          ) : (
                            <ShieldCheck className="h-5 w-5" />
                          )}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display text-sm font-extrabold text-[#0B2E22]">
                              Independent External Witness Node
                            </h3>
                            <span
                              className={`rounded-full px-2.5 py-0.5 font-mono text-[9.5px] font-extrabold uppercase tracking-wide ${
                                WATCHDOG_BASE_URL && watchdog
                                  ? !isWatchdogHealthy
                                    ? "bg-[#FF3B30] text-white"
                                    : "bg-emerald-500/15 text-[#15803D]"
                                  : "bg-amber-100 text-amber-900"
                              }`}
                            >
                              {WATCHDOG_BASE_URL && watchdog
                                ? !isWatchdogHealthy
                                  ? `ALERT (${activeAlertsCount} active)`
                                  : "HEALTHY (0 active)"
                                : "EMBEDDED MODE"}
                            </span>
                            {WATCHDOG_BASE_URL && watchdog && (
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[9.5px] font-bold ${
                                  isFresh
                                    ? "bg-emerald-500/15 text-[#15803D]"
                                    : "bg-amber-100 text-amber-900"
                                }`}
                              >
                                <Clock className="h-2.5 w-2.5" />
                                {isFresh
                                  ? `Live & Fresh · Checked ${ageLabel}${watchdog.auto_poll_enabled !== false ? ` · Auto-poll every ${intervalMin}m` : ""}`
                                  : "Stale / Awaiting Poll · Click Run External Audit Now"}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-[#0B2E22]/65">
                            {WATCHDOG_BASE_URL
                              ? `Zero-shared-infrastructure auditor at ${WATCHDOG_BASE_URL}`
                              : "Running in Embedded Monitor Mode (Deploy watchdog/ separately and set NEXT_PUBLIC_WATCHDOG_URL for zero-shared-infrastructure auditing)"}
                          </p>
                        </div>
                      </div>

                      {WATCHDOG_BASE_URL && (
                        <MagneticButton
                          variant="dark"
                          size="sm"
                          hideIcon
                          disabled={watchdogPolling}
                          onClick={() => void handlePollWatchdog()}
                        >
                          {watchdogPolling ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E1FF04]" />
                          ) : (
                            <Activity className="h-3.5 w-3.5 text-[#E1FF04]" />
                          )}
                          {watchdogPolling ? "Auditing…" : "Run External Audit Now"}
                        </MagneticButton>
                      )}
                    </div>

                    {watchdogError && (
                      <p className="mt-3 rounded-xl border border-[#FF3B30]/30 bg-[#FFF5F5] px-3 py-2 text-xs font-semibold text-[#B42318]">
                        External watchdog unreachable: {watchdogError}
                      </p>
                    )}

                    {WATCHDOG_BASE_URL && watchdog && (
                      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
                        <div className="rounded-2xl border border-[#0B2E22]/8 bg-[#FAF9F6] px-3.5 py-2.5">
                          <div className="font-mono text-[9.5px] font-bold uppercase text-[#0B2E22]/50">
                            Pinning Mode
                          </div>
                          <div className="mt-0.5 font-mono text-xs font-extrabold text-[#0B2E22]">
                            {watchdog.pinned_mode === "env_pinned" ? "ENV Pinned" : "TOFU Pinned"}
                          </div>
                        </div>
                        <div className="rounded-2xl border border-[#0B2E22]/8 bg-[#FAF9F6] px-3.5 py-2.5">
                          <div className="font-mono text-[9.5px] font-bold uppercase text-[#0B2E22]/50">
                            Verified Tree Size (MH)
                          </div>
                          <div className="mt-0.5 font-mono text-xs font-extrabold text-[#0B2E22]">
                            {watchdog.verified_checkpoints["sakshi.in/mh-revenue"]?.size ?? "—"}
                          </div>
                        </div>
                        <div className="rounded-2xl border border-[#0B2E22]/8 bg-[#FAF9F6] px-3.5 py-2.5">
                          <div className="font-mono text-[9.5px] font-bold uppercase text-[#0B2E22]/50">
                            Verified Root (MH)
                          </div>
                          <div className="mt-0.5 truncate font-mono text-xs font-extrabold text-[#0B2E22]">
                            {truncateHash(
                              watchdog.verified_checkpoints["sakshi.in/mh-revenue"]?.root_hex,
                              8,
                              6
                            )}
                          </div>
                        </div>
                        <div className="rounded-2xl border border-[#0B2E22]/8 bg-[#FAF9F6] px-3.5 py-2.5">
                          <div className="font-mono text-[9.5px] font-bold uppercase text-[#0B2E22]/50">
                            Active / Historical Alerts
                          </div>
                          <div
                            className={`mt-0.5 font-mono text-xs font-extrabold ${
                              !isWatchdogHealthy ? "text-[#FF3B30]" : "text-[#15803D]"
                            }`}
                          >
                            {activeAlertsCount} active · {historicalAlertsCount} total
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
            </section>

            {/* RIGHT: Elevated White Federation Bridge Card */}
            <section className="space-y-5 rounded-[28px] border border-[#0B2E22]/10 bg-white p-6 shadow-[0_18px_40px_-26px_rgba(11,46,34,0.18)]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#0B2E22]/8 pb-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#14C8FF]/15 text-[#0B2E22]">
                    <GitBranch className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-extrabold text-[#0B2E22]">
                      {t("monitor.federationTitle")}
                    </h3>
                    <p className="text-[11px] text-[#0B2E22]/55">
                      {t("monitor.federationSubtitle")}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <MagneticButton
                    variant="dark"
                    size="sm"
                    hideIcon
                    disabled={anchoringDir !== null}
                    onClick={() => void handleAnchor("mh_to_ka")}
                  >
                    {anchoringDir === "mh_to_ka" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E1FF04]" />
                    ) : (
                      <ArrowLeftRight className="h-3.5 w-3.5 text-[#E1FF04]" />
                    )}
                    {t("monitor.crossAnchorBtn")}
                  </MagneticButton>
                  <button
                    type="button"
                    onClick={() => void handleAnchor("ka_to_mh")}
                    disabled={anchoringDir !== null}
                    title={t("monitor.reverseAnchorTitle")}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#0B2E22]/15 bg-[#F1F2EE] px-3 py-2 text-xs font-bold text-[#0B2E22] hover:bg-[#0B2E22] hover:text-[#E1FF04] disabled:opacity-60"
                  >
                    {anchoringDir === "ka_to_mh" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      t("monitor.anchorKaToMh")
                    )}
                  </button>
                </div>
              </div>

              {lastAnchorReceipt && (
                <div
                  className={`rounded-2xl border p-4 text-xs ${
                    lastAnchorReceipt.verified
                      ? "border-[#0B2E22]/12 bg-[#0B2E22] text-white"
                      : "border-[#FF3B30]/40 bg-[#FFF5F5] text-[#B42318]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-extrabold">
                      <CheckCircle2
                        className={`h-4 w-4 ${
                          lastAnchorReceipt.verified ? "text-[#E1FF04]" : "text-[#FF3B30]"
                        }`}
                      />
                      {lastAnchorReceipt.verified
                        ? t("monitor.anchorVerified")
                        : t("monitor.anchorFailed")}
                    </span>
                    <span className="rounded-full bg-white/12 px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#14C8FF]">
                      {t("monitor.anchorSteps", {
                        index: lastAnchorReceipt.anchor_index,
                        steps: lastAnchorReceipt.inclusion_proof.length,
                      })}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] opacity-85">
                    {lastAnchorReceipt.detail}
                  </p>
                </div>
              )}

              {federation && (
                <>
                  {/* Animated SVG Bridge Connecting MH ↔ KA */}
                  <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
                    <BridgeNodeCard
                      node={federation.mh}
                      label={t("monitor.mhLabel")}
                      roleTag={t("monitor.rolePrimary")}
                      highlight="forest"
                    />

                    <div className="flex shrink-0 flex-row items-center justify-center gap-1.5 sm:w-20 sm:flex-col">
                      <svg
                        viewBox="0 0 80 34"
                        className="h-8 w-20 overflow-visible"
                        aria-hidden="true"
                      >
                        <line
                          x1="4"
                          y1="12"
                          x2="76"
                          y2="12"
                          stroke="#0B2E22"
                          strokeOpacity="0.2"
                          strokeWidth="2"
                          strokeDasharray="4 4"
                        />
                        <line
                          x1="4"
                          y1="22"
                          x2="76"
                          y2="22"
                          stroke="#0B2E22"
                          strokeOpacity="0.2"
                          strokeWidth="2"
                          strokeDasharray="4 4"
                        />
                        <motion.circle
                          cy="12"
                          r="4"
                          fill="#14C8FF"
                          animate={{ cx: [6, 74] }}
                          transition={{ duration: 1.8, repeat: Infinity, ease: "linear" }}
                        />
                        <motion.circle
                          cy="22"
                          r="3.5"
                          fill="#0B2E22"
                          animate={{ cx: [74, 6] }}
                          transition={{ duration: 2.1, repeat: Infinity, ease: "linear" }}
                        />
                      </svg>
                      <span className="rounded-full bg-[#E1FF04] px-2.5 py-0.5 font-mono text-[9.5px] font-extrabold text-[#0B2E22] whitespace-nowrap">
                        {t("monitor.anchorsCountBadge", {
                          count: federation.anchor_count,
                        })}
                      </span>
                    </div>

                    <BridgeNodeCard
                      node={federation.ka}
                      label={t("monitor.kaLabel")}
                      roleTag={t("monitor.rolePeer")}
                      highlight="cyan"
                    />
                  </div>

                  {/* Verified Cross-Anchor Receipts */}
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <h4 className="font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-[#0B2E22]/60">
                        {t("monitor.anchorsList")}
                      </h4>
                      <span className="font-mono text-[11px] font-bold text-[#0B2E22]/60">
                        {federation.anchor_count}
                      </span>
                    </div>

                    {sortedAnchors.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-[#0B2E22]/20 bg-[#FAF9F6] px-4 py-6 text-center text-xs text-[#0B2E22]/55">
                        {t("monitor.noAnchors")}
                      </div>
                    ) : (
                      <div className="overflow-hidden rounded-2xl border border-[#0B2E22]/10">
                        <div className="max-h-64 overflow-auto">
                          <table className="w-full border-collapse text-left text-[11px]">
                            <thead className="sticky top-0 bg-[#FAF9F6]">
                              <tr className="border-b border-[#0B2E22]/8 font-mono text-[10px] font-extrabold uppercase text-[#0B2E22]/55">
                                <th className="px-3.5 py-2.5">{t("monitor.colDirection")}</th>
                                <th className="px-2 py-2.5">{t("monitor.colIndex")}</th>
                                <th className="px-2 py-2.5">{t("monitor.colSizes")}</th>
                                <th className="px-3.5 py-2.5">{t("monitor.colSourceRoot")}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#0B2E22]/6 bg-white">
                              {sortedAnchors.map((item) => (
                                <tr key={`${item.id}-${item.anchor_index}`}>
                                  <td className="px-3.5 py-2.5 font-mono font-bold text-[#0B2E22]">
                                    <span className="inline-flex items-center gap-1">
                                      {item.source_origin.replace("sakshi.in/", "")}
                                      <ArrowRight className="h-3 w-3 text-[#14C8FF]" />
                                      {item.target_origin.replace("sakshi.in/", "")}
                                    </span>
                                  </td>
                                  <td className="px-2 py-2.5 font-mono font-extrabold text-[#15803D]">
                                    #{item.anchor_index}
                                  </td>
                                  <td className="px-2 py-2.5 font-mono font-semibold text-[#0B2E22]/70">
                                    {item.source_cp.size}→{item.target_cp.size}
                                  </td>
                                  <td className="px-3.5 py-2.5">
                                    <div className="inline-flex items-center gap-1">
                                      <code className="font-mono font-semibold text-[#0B2E22]">
                                        {truncateHash(item.source_cp.root_hex, 7, 5)}
                                      </code>
                                      <CopyHashButton value={item.source_cp.root_hex} />
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

export default MonitorDashboard;
