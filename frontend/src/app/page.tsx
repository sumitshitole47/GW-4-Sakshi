"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  Activity,
  Building2,
  Flame,
  LayoutGrid,
  QrCode,
  ShieldCheck,
} from "lucide-react";
import {
  getFederationStatus,
  getHealth,
  waitForBackendReady,
  type HealthResponse,
} from "@/lib/api";
import { cacheTrustState } from "@/lib/crypto-offline";
import { useI18n, type Locale } from "@/lib/i18n";
import { BackendWakeBanner } from "@/components/BackendWakeBanner";
import { BentoShowcase } from "@/components/BentoShowcase";
import {
  JudgeDemoGuide,
  JudgeDemoTriggerButton,
} from "@/components/JudgeDemoGuide";
import { CitizenVerifier } from "@/components/CitizenVerifier";
import { QrGossipWitness } from "@/components/QrGossipWitness";
import { DepartmentConsole } from "@/components/DepartmentConsole";
import { MonitorDashboard } from "@/components/MonitorDashboard";
import { RedTeamLab } from "@/components/RedTeamLab";
import { MagneticButton } from "@/components/motion/MagneticButton";

type TabId = "showcase" | "citizen" | "gossip" | "console" | "monitor" | "redteam";

interface SelectedRecord {
  recordId: string;
  dept: string;
}

const LOCALE_OPTIONS: Array<{ code: Locale; label: string }> = [
  { code: "en", label: "EN" },
  { code: "hi", label: "हिं" },
  { code: "mr", label: "मरा" },
];

export default function Home() {
  const { locale, setLocale, t } = useI18n();

  const [activeTab, setActiveTab] = useState<TabId>("showcase");
  const [selectedRecord, setSelectedRecord] = useState<SelectedRecord | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthOffline, setHealthOffline] = useState(false);
  const [wakeState, setWakeState] = useState<"idle" | "waking" | "failed">("idle");
  const [wakeElapsed, setWakeElapsed] = useState(0);
  const [wakeTrigger, setWakeTrigger] = useState(0);
  const [demoOpen, setDemoOpen] = useState(false);
  const [demoStep, setDemoStep] = useState(0);

  // Lock window scroll only when inside Studio workbench views; keep Showcase smoothly scrollable
  useEffect(() => {
    const isStudio = activeTab !== "showcase";
    document.documentElement.classList.toggle("sakshi-studio-lock", isStudio);
    document.body.classList.toggle("sakshi-studio-lock", isStudio);
    if (!isStudio) {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
    return () => {
      document.documentElement.classList.remove("sakshi-studio-lock");
      document.body.classList.remove("sakshi-studio-lock");
    };
  }, [activeTab]);

  const syncTrust = useCallback(async () => {
    const [h, fed] = await Promise.all([
      getHealth(),
      getFederationStatus().catch(() => null),
    ]);
    if (h.active_keys && h.active_keys.length > 0) {
      const cp = fed?.mh?.checkpoint
        ? {
            origin: fed.mh.checkpoint.origin,
            key_id: fed.mh.checkpoint.key_id,
            size: fed.mh.checkpoint.size,
            root_hex: fed.mh.checkpoint.root_hex,
            ts: fed.mh.checkpoint.ts,
            sig_hex: fed.mh.checkpoint.sig_hex,
          }
        : undefined;
      cacheTrustState(h.active_keys, cp);
    }
    return h;
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      const h = await syncTrust();
      setHealth(h);
      setHealthOffline(false);
    } catch {
      setHealthOffline(true);
    }
  }, [syncTrust]);

  useEffect(() => {
    let active = true;
    const ac = new AbortController();

    const poll = async () => {
      try {
        const h = await syncTrust();
        if (!active) return;
        setHealth(h);
        setHealthOffline(false);
        setWakeState("idle");
      } catch {
        if (!active) return;
        setHealthOffline(true);
        // Only run cold-start auto-retry on initial load when browser is online
        if (typeof navigator !== "undefined" && navigator.onLine !== false) {
          setWakeState("waking");
          setWakeElapsed(0);
          const ok = await waitForBackendReady({
            signal: ac.signal,
            onAttempt: (_, elapsed) => {
              if (active) setWakeElapsed(elapsed);
            },
          });
          if (!active) return;
          if (ok) {
            try {
              const h2 = await syncTrust();
              if (!active) return;
              setHealth(h2);
              setHealthOffline(false);
              setWakeState("idle");
            } catch {
              if (active) setWakeState("failed");
            }
          } else {
            setWakeState("failed");
          }
        }
      }
    };

    void poll();
    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const h = await syncTrust();
          if (!active) return;
          setHealth(h);
          setHealthOffline(false);
          setWakeState("idle");
        } catch {
          if (active) setHealthOffline(true);
        }
      })();
    }, 10000);
    return () => {
      active = false;
      ac.abort();
      window.clearInterval(timer);
    };
  }, [syncTrust, wakeTrigger]);

  const handleNavigate = useCallback(
    (tab: TabId, record?: SelectedRecord) => {
      if (record) setSelectedRecord(record);
      setActiveTab(tab);
    },
    []
  );

  const handleVerifyRecord = useCallback((recordId: string, dept: string) => {
    setSelectedRecord({ recordId, dept });
    setActiveTab("citizen");
  }, []);

  const isAlert =
    health !== null &&
    (health.monitor_status === "ALERT" || health.monitor_alerts > 0);

  const navItems: Array<{
    id: TabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "showcase", label: t("nav.pill.showcase"), icon: LayoutGrid },
    { id: "citizen", label: t("nav.pill.verify"), icon: ShieldCheck },
    { id: "gossip", label: t("nav.pill.gossip"), icon: QrCode },
    { id: "console", label: t("nav.pill.office"), icon: Building2 },
    { id: "monitor", label: t("nav.pill.watchdog"), icon: Activity },
    { id: "redteam", label: t("nav.pill.attacklab"), icon: Flame },
  ];

  const isStudio = activeTab !== "showcase";

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`relative flex w-full flex-col bg-[#F1F2EE] text-[#0B2E22] ${
          isStudio ? "h-screen overflow-hidden" : "min-h-screen"
        }`}
      >
        {/* Subtle top architectural glow on Showcase */}
        {!isStudio && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[480px] sakshi-dot-grid opacity-55 [mask-image:linear-gradient(to_bottom,black,transparent)]"
          />
        )}

        {/* Top Floating Glass Pill Navbar */}
        <header className="sticky top-0 z-30 w-full px-3 pt-3 pb-2 sm:px-5 lg:px-8">
          <div className="sakshi-glass-nav mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-2.5 rounded-[28px] px-3.5 py-2 md:flex-nowrap md:rounded-full md:px-4">
            {/* Left: Brand Mark with live pulsing status dot */}
            <button
              type="button"
              onClick={() => setActiveTab("showcase")}
              className="flex shrink-0 cursor-pointer items-center gap-2.5 rounded-full pr-2 text-left transition hover:opacity-90"
            >
              <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0B2E22] text-[#E1FF04] shadow-xs">
                <ShieldCheck className="h-4.5 w-4.5" />
                <span
                  aria-label={isAlert ? "Alert active" : healthOffline ? "Offline" : "Live healthy"}
                  className={`absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-white ${
                    healthOffline
                      ? "bg-amber-400"
                      : isAlert
                        ? "animate-pulse bg-[#FF3B30]"
                        : "animate-pulse bg-emerald-500"
                  }`}
                />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="font-display text-[15px] font-extrabold tracking-tight text-[#0B2E22]">
                  {t("brand.title")}
                </span>
                <span className="hidden font-devanagari text-xs font-bold text-[#0B2E22]/65 sm:inline">
                  {t("brand.native")}
                </span>
              </div>
            </button>

            {/* Center: Sliding Pill Navigation Tabs */}
            <nav
              aria-label="Primary navigation"
              className="order-3 flex w-full items-center gap-0.5 overflow-x-auto rounded-full bg-[#F1F2EE]/90 p-1 md:order-none md:w-auto"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const showAlertDot = item.id === "monitor" && isAlert;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`relative flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                      isActive
                        ? "text-[#E1FF04]"
                        : "text-[#0B2E22]/72 hover:text-[#0B2E22]"
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="activeNavPill"
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-full bg-[#0B2E22] shadow-sm"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <Icon className="h-3.5 w-3.5" />
                      <span>{item.label}</span>
                      {showAlertDot && (
                        <span className="h-2 w-2 rounded-full bg-[#FF3B30] animate-pulse" />
                      )}
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Right: Language Pill Toggle + Magnetic CTA */}
            <div className="flex shrink-0 items-center gap-2">
              <div
                role="group"
                aria-label={t("header.language")}
                className="flex items-center rounded-full border border-[rgba(11,46,34,0.1)] bg-[#F1F2EE] p-0.5"
              >
                {LOCALE_OPTIONS.map((opt) => {
                  const active = locale === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => setLocale(opt.code)}
                      className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                        active
                          ? "bg-[#0B2E22] text-[#E1FF04] shadow-2xs"
                          : "text-[#0B2E22]/70 hover:text-[#0B2E22]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <JudgeDemoTriggerButton
                active={demoOpen}
                onClick={() => {
                  if (!demoOpen) {
                    setDemoOpen(true);
                    setDemoStep(0);
                    setActiveTab("citizen");
                  } else {
                    setDemoOpen(false);
                  }
                }}
              />

              <div className="hidden lg:block">
                <MagneticButton
                  variant="lime"
                  size="sm"
                  onClick={() => setActiveTab("citizen")}
                >
                  {t("nav.launchVerifier")}
                </MagneticButton>
              </div>
            </div>
          </div>
        </header>

        {/* Interactive 3-Minute Judge Demo Walkthrough Bar */}
        <JudgeDemoGuide
          open={demoOpen}
          step={demoStep}
          onStepChange={setDemoStep}
          onJumpTab={(tab) => setActiveTab(tab)}
          onClose={() => setDemoOpen(false)}
        />

        {/* Cold-start Wake Banner (only when initial load hits sleeping backend) */}
        {wakeState !== "idle" && health === null && (
          <div className="mx-auto w-full max-w-[1380px] px-3 pb-2 sm:px-5 lg:px-8">
            <BackendWakeBanner
              compact
              status={wakeState}
              elapsedSec={wakeElapsed}
              onRetry={() => setWakeTrigger((n) => n + 1)}
            />
          </div>
        )}

        {/* Main Content Stage with Smooth AnimatePresence Transitions */}
        <main
          className={`relative flex w-full flex-1 flex-col ${
            isStudio
              ? "min-h-0 overflow-hidden px-3 pb-3 sm:px-5 sm:pb-4 lg:px-8"
              : ""
          }`}
        >
          <AnimatePresence mode="wait">
            {activeTab === "showcase" && (
              <motion.div
                key="view-showcase"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                className="w-full"
              >
                <BentoShowcase
                  health={health}
                  healthOffline={healthOffline}
                  onNavigate={handleNavigate}
                  onHealthChanged={() => void refreshHealth()}
                />
              </motion.div>
            )}

            {isStudio && (
              <motion.div
                key={`view-${activeTab}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="mx-auto flex h-full min-h-0 w-full max-w-[1440px] flex-1 flex-col overflow-hidden rounded-[28px] border border-[rgba(11,46,34,0.09)] bg-white shadow-[0_24px_60px_-28px_rgba(11,46,34,0.18)]"
              >
                {activeTab === "citizen" && (
                  <CitizenVerifier
                    selectedRecordId={selectedRecord?.recordId ?? null}
                    selectedDept={selectedRecord?.dept ?? null}
                    onRecordChanged={refreshHealth}
                  />
                )}

                {activeTab === "gossip" && <QrGossipWitness />}

                {activeTab === "console" && (
                  <DepartmentConsole
                    onVerifyRecord={handleVerifyRecord}
                    onDataChanged={refreshHealth}
                  />
                )}

                {activeTab === "monitor" && (
                  <MonitorDashboard onDataChanged={refreshHealth} />
                )}

                {activeTab === "redteam" && (
                  <RedTeamLab onDataChanged={refreshHealth} />
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>
    </MotionConfig>
  );
}
