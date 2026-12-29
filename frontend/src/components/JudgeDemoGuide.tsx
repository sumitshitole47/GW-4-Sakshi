"use client";

import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  Play,
  Sparkles,
  X,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";

export type DemoTabTarget =
  | "showcase"
  | "citizen"
  | "gossip"
  | "console"
  | "monitor"
  | "redteam";

export interface JudgeDemoGuideProps {
  open: boolean;
  step: number;
  onStepChange: (nextStep: number) => void;
  onJumpTab: (tab: DemoTabTarget) => void;
  onClose: () => void;
}

const DEMO_STEPS: Array<{
  titleKey: string;
  bodyKey: string;
  ctaKey: string;
  tab: DemoTabTarget;
}> = [
  {
    titleKey: "demo.step1Title",
    bodyKey: "demo.step1Body",
    ctaKey: "demo.jumpVerify",
    tab: "citizen",
  },
  {
    titleKey: "demo.step2Title",
    bodyKey: "demo.step2Body",
    ctaKey: "demo.jumpVerify",
    tab: "citizen",
  },
  {
    titleKey: "demo.step3Title",
    bodyKey: "demo.step3Body",
    ctaKey: "demo.jumpWatchdog",
    tab: "monitor",
  },
  {
    titleKey: "demo.step4Title",
    bodyKey: "demo.step4Body",
    ctaKey: "demo.jumpAttackLab",
    tab: "redteam",
  },
  {
    titleKey: "demo.step5Title",
    bodyKey: "demo.step5Body",
    ctaKey: "demo.jumpVerify",
    tab: "citizen",
  },
];

export function JudgeDemoTriggerButton({
  onClick,
  active = false,
}: {
  onClick: () => void;
  active?: boolean;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-extrabold whitespace-nowrap transition ${
        active
          ? "bg-[#0B2E22] text-[#E1FF04]"
          : "border border-[#0B2E22]/15 bg-[#E1FF04]/70 text-[#0B2E22] hover:bg-[#0B2E22] hover:text-[#E1FF04]"
      }`}
    >
      <Play className="h-3 w-3 fill-current" />
      <span className="hidden sm:inline">{t("demo.startBtn")}</span>
      <span className="sm:hidden">{t("demo.startShort")}</span>
    </button>
  );
}

export function JudgeDemoGuide({
  open,
  step,
  onStepChange,
  onJumpTab,
  onClose,
}: JudgeDemoGuideProps) {
  const { t } = useI18n();
  const safeStep = Math.max(0, Math.min(DEMO_STEPS.length - 1, step));
  const current = DEMO_STEPS[safeStep];

  const goTo = (idx: number) => {
    const clamped = Math.max(0, Math.min(DEMO_STEPS.length - 1, idx));
    onStepChange(clamped);
    onJumpTab(DEMO_STEPS[clamped].tab);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="judge-demo-bar"
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.2 }}
          className="mx-auto w-full max-w-[1380px] px-3 pb-2 sm:px-5 lg:px-8"
        >
          <div className="rounded-[24px] border border-[#0B2E22]/15 bg-[#0B2E22] px-4 py-3 text-white shadow-[0_18px_40px_-24px_rgba(11,46,34,0.6)]">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#E1FF04] text-[#0B2E22]">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-white/12 px-2 py-0.5 font-mono text-[10px] font-extrabold text-[#14C8FF]">
                      {safeStep + 1} / {DEMO_STEPS.length}
                    </span>
                    <h3 className="font-display text-xs font-extrabold text-[#E1FF04] sm:text-sm">
                      {t(current.titleKey)}
                    </h3>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-white/85 sm:text-xs">
                    {t(current.bodyKey)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 lg:shrink-0">
                <button
                  type="button"
                  onClick={() => onJumpTab(current.tab)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#14C8FF]/20 px-3 py-1.5 text-[11px] font-bold text-[#14C8FF] transition hover:bg-[#14C8FF] hover:text-[#0B2E22]"
                >
                  <Compass className="h-3 w-3" />
                  {t(current.ctaKey)}
                </button>

                <button
                  type="button"
                  disabled={safeStep === 0}
                  onClick={() => goTo(safeStep - 1)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-white/20 disabled:opacity-40"
                >
                  <ArrowLeft className="h-3 w-3" />
                  {t("demo.prev")}
                </button>

                {safeStep < DEMO_STEPS.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => goTo(safeStep + 1)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#E1FF04] px-3 py-1.5 text-[11px] font-extrabold text-[#0B2E22] transition hover:bg-white"
                  >
                    {t("demo.next")}
                    <ArrowRight className="h-3 w-3" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#E1FF04] px-3 py-1.5 text-[11px] font-extrabold text-[#0B2E22] transition hover:bg-white"
                  >
                    {t("demo.finish")}
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t("common.close")}
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-white/10 text-white transition hover:bg-white/20"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default JudgeDemoGuide;
