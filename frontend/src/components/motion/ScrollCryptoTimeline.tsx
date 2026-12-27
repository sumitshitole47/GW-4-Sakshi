"use client";

import React, { useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useScroll,
  useSpring,
  useTransform,
} from "framer-motion";
import {
  CheckCircle2,
  Cpu,
  Lock,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Zap,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";

export function ScrollCryptoTimeline() {
  const { t } = useI18n();
  const sectionRef = useRef<HTMLDivElement>(null);
  const [activeBeat, setActiveBeat] = useState(0);
  const [forkMode, setForkMode] = useState(true);

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end end"],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 28,
    mass: 0.35,
  });

  const progressWidth = useTransform(smoothProgress, [0, 1], ["0%", "100%"]);

  useMotionValueEvent(scrollYProgress, "change", (latest) => {
    const idx = Math.min(3, Math.max(0, Math.floor(latest * 4)));
    setActiveBeat((prev) => (prev === idx ? prev : idx));
  });

  const beats = [
    {
      num: "01",
      title: t("timeline.beat1Title"),
      pill: t("timeline.beat1Pill"),
      desc: t("timeline.beat1Desc"),
      metric: "0 Bytes PII",
      accent: "#14C8FF",
      icon: Lock,
    },
    {
      num: "02",
      title: t("timeline.beat2Title"),
      pill: t("timeline.beat2Pill"),
      desc: t("timeline.beat2Desc"),
      metric: "0x00 → 0x01",
      accent: "#E1FF04",
      icon: ShieldCheck,
    },
    {
      num: "03",
      title: t("timeline.beat3Title"),
      pill: t("timeline.beat3Pill"),
      desc: t("timeline.beat3Desc"),
      metric: "142B QR",
      accent: "#FF3B30",
      icon: QrCode,
    },
    {
      num: "04",
      title: t("timeline.beat4Title"),
      pill: t("timeline.beat4Pill"),
      desc: t("timeline.beat4Desc"),
      metric: "0.24 ms",
      accent: "#E1FF04",
      icon: Zap,
    },
  ];

  const handleSelectBeat = (idx: number) => {
    setActiveBeat(idx);
    const el = sectionRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const top = window.scrollY + rect.top;
    const scrollable = Math.max(0, el.offsetHeight - window.innerHeight);
    const targetY = top + (idx / 3.25) * scrollable;
    window.scrollTo({ top: targetY, behavior: "smooth" });
  };

  const currentBeat = beats[activeBeat];

  return (
    <section
      ref={sectionRef}
      aria-label={t("timeline.heading")}
      className="relative mx-auto mt-10 w-full max-w-[1380px] md:min-h-[240vh]"
    >
      <div className="md:sticky md:top-24">
        <div className="overflow-hidden rounded-[32px] border border-[rgba(11,46,34,0.08)] bg-white p-5 shadow-[0_24px_60px_-28px_rgba(11,46,34,0.18)] sm:p-8">
          {/* Header + Progress Bar */}
          <div className="flex flex-col gap-4 border-b border-[rgba(11,46,34,0.08)] pb-5 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="font-mono text-[11px] font-bold tracking-[0.14em] text-[#0B2E22]/55 uppercase">
                {t("timeline.eyebrow")}
              </p>
              <h2 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.03em] text-[#0B2E22] sm:text-4xl">
                {t("timeline.heading")}
              </h2>
            </div>

            {/* Interactive 4 Beat Pills */}
            <div className="flex shrink-0 flex-wrap gap-2 lg:flex-nowrap">
              {beats.map((b, i) => {
                const isActive = activeBeat === i;
                return (
                  <button
                    key={b.num}
                    type="button"
                    onClick={() => handleSelectBeat(i)}
                    className={`relative shrink-0 cursor-pointer whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-bold transition ${
                      isActive
                        ? "bg-[#0B2E22] text-[#E1FF04] shadow-sm"
                        : "bg-[#F1F2EE] text-[#0B2E22]/70 hover:bg-[#E8EAE3] hover:text-[#0B2E22]"
                    }`}
                  >
                    <span className="font-mono opacity-75">{b.num}</span>{" "}
                    <span>{b.pill}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Smooth Scroll Progress Track */}
          <div className="relative h-1 w-full overflow-hidden rounded-full bg-[#F1F2EE] my-5">
            <motion.div
              style={{ width: progressWidth }}
              className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#14C8FF] via-[#0B2E22] to-[#E1FF04]"
            />
          </div>

          {/* Main Split Interactive Stage */}
          <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
            {/* Left Copy Column */}
            <div className="lg:col-span-5">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeBeat}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-4"
                >
                  <div className="inline-flex items-center gap-2 rounded-full border border-[rgba(11,46,34,0.12)] bg-[#F1F2EE] px-3 py-1 font-mono text-xs font-bold text-[#0B2E22]">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: currentBeat.accent }}
                    />
                    <span>{currentBeat.metric}</span>
                  </div>

                  <h3 className="font-display text-2xl font-extrabold leading-tight tracking-[-0.03em] text-[#0B2E22] sm:text-3xl">
                    {currentBeat.title}
                  </h3>

                  <p className="text-sm leading-relaxed text-[#0B2E22]/75 sm:text-base">
                    {currentBeat.desc}
                  </p>

                  {/* Mini beat step indicator */}
                  <div className="flex flex-col gap-2 pt-2">
                    {beats.map((b, i) => {
                      const Icon = b.icon;
                      const isActive = activeBeat === i;
                      return (
                        <button
                          key={b.num}
                          type="button"
                          onClick={() => handleSelectBeat(i)}
                          className={`flex cursor-pointer items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition ${
                            isActive
                              ? "border-[#0B2E22] bg-[#0B2E22] text-white"
                              : "border-transparent bg-[#F1F2EE]/75 text-[#0B2E22]/70 hover:bg-[#F1F2EE]"
                          }`}
                        >
                          <div
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                              isActive
                                ? "bg-[#E1FF04] text-[#0B2E22]"
                                : "bg-white text-[#0B2E22]"
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </div>
                          <span className="text-xs font-bold">{b.title}</span>
                          <span className="ml-auto font-mono text-[10px] opacity-70">
                            {b.num}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Right Deep Forest Green Animated SVG Stage */}
            <div className="sakshi-dot-grid-dark relative min-h-[360px] overflow-hidden rounded-[28px] border border-white/10 bg-[#0B2E22] p-6 text-white sm:min-h-[410px] lg:col-span-7">
              <div className="pointer-events-none absolute -top-20 -right-20 h-60 w-60 rounded-full bg-[#14C8FF]/18 blur-3xl" />
              <div className="pointer-events-none absolute -bottom-24 -left-16 h-60 w-60 rounded-full bg-[#E1FF04]/14 blur-3xl" />

              <AnimatePresence mode="wait">
                {activeBeat === 0 && (
                  <motion.div
                    key="beat-0"
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ duration: 0.35 }}
                    className="relative z-10 flex h-full min-h-[330px] flex-col items-center justify-center gap-6"
                  >
                    <div className="flex w-full max-w-xl flex-col items-center justify-between gap-4 sm:flex-row">
                      {/* Synthetic Pune 7/12 Card sliding into prism */}
                      <motion.div
                        initial={{ x: -24, opacity: 0 }}
                        animate={{ x: 0, opacity: 1 }}
                        transition={{ type: "spring", stiffness: 220, damping: 20 }}
                        className="w-full max-w-[210px] rounded-2xl border border-white/15 bg-white p-4 text-[#0B2E22] shadow-lg"
                      >
                        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                          <span className="font-mono text-[10px] font-bold text-emerald-700">
                            7/12 PUNE
                          </span>
                          <Lock className="h-3.5 w-3.5 text-[#0B2E22]/50" />
                        </div>
                        <div className="mt-2.5 space-y-1.5 text-[11px]">
                          <div className="rounded bg-[#F1F2EE] px-2 py-1 font-semibold">
                            Owner: Rajesh Patil
                          </div>
                          <div className="rounded bg-[#F1F2EE] px-2 py-1 font-mono text-[10px]">
                            Survey: 142/B · 2.4 Ha
                          </div>
                          <div className="rounded bg-amber-100/70 px-2 py-1 font-mono text-[10px] text-amber-900">
                            Vault Encrypted (AES)
                          </div>
                        </div>
                      </motion.div>

                      {/* Glowing SHA-256 Hashing Prism */}
                      <motion.div
                        animate={{ rotate: [0, 6, -6, 0], scale: [1, 1.06, 1] }}
                        transition={{ duration: 3.4, repeat: Infinity, ease: "easeInOut" }}
                        className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-3xl border border-[#14C8FF]/50 bg-[#08241A] shadow-[0_0_40px_rgba(20,200,255,0.35)]"
                      >
                        <Cpu className="h-9 w-9 text-[#14C8FF]" />
                        <span className="absolute -bottom-6 whitespace-nowrap font-mono text-[10px] font-bold text-[#14C8FF]">
                          SHA-256 + SALT
                        </span>
                      </motion.div>

                      {/* Glowing Zero-PII Fingerprint exiting */}
                      <motion.div
                        initial={{ x: 24, opacity: 0 }}
                        animate={{ x: 0, opacity: 1 }}
                        transition={{ type: "spring", stiffness: 220, damping: 20, delay: 0.15 }}
                        className="w-full max-w-[190px] rounded-2xl border border-[#14C8FF]/50 bg-[#14C8FF]/12 p-4 shadow-[0_0_30px_rgba(20,200,255,0.22)]"
                      >
                        <div className="font-mono text-[10px] font-bold text-[#14C8FF]">
                          PUBLIC LOG ENTRY
                        </div>
                        <div className="mt-2 break-all font-mono text-xs font-bold text-white">
                          0x00 a9f3…c821
                        </div>
                        <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#E1FF04] px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#0B2E22]">
                          <CheckCircle2 className="h-3 w-3" />0 BYTES PII
                        </div>
                      </motion.div>
                    </div>
                  </motion.div>
                )}

                {activeBeat === 1 && (
                  <motion.div
                    key="beat-1"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -12 }}
                    transition={{ duration: 0.35 }}
                    className="relative z-10 flex h-full min-h-[330px] flex-col items-center justify-center"
                  >
                    <svg viewBox="0 0 420 260" className="w-full max-w-[440px]">
                      {/* Merkle branches */}
                      <motion.path
                        d="M90 210 L150 135 L210 62 L270 135 L330 210 M150 135 L210 210 M270 135 L210 210"
                        fill="none"
                        stroke="rgba(255,255,255,0.2)"
                        strokeWidth="2"
                      />
                      <motion.path
                        d="M90 210 L150 135 L210 62"
                        fill="none"
                        stroke="#E1FF04"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                        initial={{ pathLength: 0 }}
                        animate={{ pathLength: 1 }}
                        transition={{ duration: 1.2, ease: "easeInOut" }}
                      />

                      {/* Root Ed25519 Stamp */}
                      <motion.g
                        initial={{ scale: 0.85, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ delay: 0.9, type: "spring", stiffness: 260 }}
                        style={{ transformOrigin: "210px 56px" }}
                      >
                        <rect
                          x="130"
                          y="26"
                          width="160"
                          height="50"
                          rx="25"
                          fill="#E1FF04"
                        />
                        <text
                          x="210"
                          y="49"
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight="800"
                          fill="#0B2E22"
                          className="font-mono"
                        >
                          SIGNED ROOT
                        </text>
                        <text
                          x="210"
                          y="64"
                          textAnchor="middle"
                          fontSize="9.5"
                          fontWeight="700"
                          fill="#0B2E22"
                          className="font-mono"
                        >
                          Ed25519 · 142B
                        </text>
                      </motion.g>

                      {/* Mid Level 0x01 Nodes */}
                      <g>
                        <rect x="108" y="118" width="84" height="34" rx="17" fill="#124231" stroke="#E1FF04" strokeWidth="2" />
                        <text x="150" y="139" textAnchor="middle" fontSize="11" fill="#E1FF04" className="font-mono" fontWeight="700">0x01 Hash</text>
                        <rect x="228" y="118" width="84" height="34" rx="17" fill="#124231" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" />
                        <text x="270" y="139" textAnchor="middle" fontSize="11" fill="#FFFFFF" fillOpacity="0.8" className="font-mono">0x01 Hash</text>
                      </g>

                      {/* Leaf 0x00 Nodes */}
                      {[
                        { x: 90, label: "0x00 Leaf", active: true },
                        { x: 210, label: "0x00 Sib", active: false },
                        { x: 330, label: "0x00 Log", active: false },
                      ].map((leaf) => (
                        <g key={leaf.x}>
                          <rect
                            x={leaf.x - 42}
                            y="194"
                            width="84"
                            height="34"
                            rx="17"
                            fill={leaf.active ? "#14C8FF" : "#08241A"}
                            stroke={leaf.active ? "#14C8FF" : "rgba(255,255,255,0.25)"}
                            strokeWidth="1.5"
                          />
                          <text
                            x={leaf.x}
                            y="215"
                            textAnchor="middle"
                            fontSize="10.5"
                            fontWeight="700"
                            fill={leaf.active ? "#0B2E22" : "#FFFFFF"}
                            className="font-mono"
                          >
                            {leaf.label}
                          </text>
                        </g>
                      ))}
                    </svg>
                  </motion.div>
                )}

                {activeBeat === 2 && (
                  <motion.div
                    key="beat-2"
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: 0.22 }}
                    className="relative z-10 flex h-full min-h-[330px] flex-col items-center justify-center gap-5"
                  >
                    <div className="flex items-center gap-2 rounded-full border border-white/15 bg-white/8 p-1">
                      <button
                        type="button"
                        onClick={() => setForkMode(false)}
                        className={`cursor-pointer rounded-full px-3.5 py-1 text-xs font-bold transition ${
                          !forkMode ? "bg-[#E1FF04] text-[#0B2E22]" : "text-white/70"
                        }`}
                      >
                        Honest Match
                      </button>
                      <button
                        type="button"
                        onClick={() => setForkMode(true)}
                        className={`cursor-pointer rounded-full px-3.5 py-1 text-xs font-bold transition ${
                          forkMode ? "bg-[#FF3B30] text-white" : "text-white/70"
                        }`}
                      >
                        Simulate Fork
                      </button>
                    </div>

                    <div className="flex w-full max-w-lg items-center justify-between gap-4">
                      {/* Phone A */}
                      <div className="flex w-36 flex-col items-center rounded-[26px] border border-white/20 bg-[#082219] p-4 shadow-xl">
                        <Smartphone className="h-5 w-5 text-[#E1FF04]" />
                        <span className="mt-1 font-mono text-[10px] font-bold text-white/80">
                          CITIZEN A
                        </span>
                        <div className="mt-3 rounded-xl bg-white p-2">
                          <QrCode className="h-12 w-12 text-[#0B2E22]" />
                        </div>
                        <span className="mt-2 font-mono text-[10px] text-[#E1FF04]">
                          root: 8f2a…
                        </span>
                      </div>

                      {/* Beam + Fork Lightning */}
                      <div className="relative flex flex-1 flex-col items-center justify-center">
                        <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                          <motion.div
                            animate={{ x: ["-40%", "140%"] }}
                            transition={{ duration: 1.5, repeat: Infinity, ease: "linear" }}
                            className={`h-full w-1/2 rounded-full ${
                              forkMode ? "bg-[#FF3B30]" : "bg-[#E1FF04]"
                            }`}
                          />
                        </div>
                        <motion.div
                          key={forkMode ? "fork" : "ok"}
                          initial={{ scale: 0.7, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          className={`mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[11px] font-extrabold ${
                            forkMode
                              ? "bg-[#FF3B30] text-white shadow-[0_0_24px_rgba(255,59,48,0.65)]"
                              : "bg-[#E1FF04] text-[#0B2E22]"
                          }`}
                        >
                          {forkMode ? (
                            <>
                              <ShieldAlert className="h-3.5 w-3.5" />
                              FORK PROVEN!
                            </>
                          ) : (
                            <>
                              <ShieldCheck className="h-3.5 w-3.5" />
                              SAME HISTORY
                            </>
                          )}
                        </motion.div>
                        <span className="mt-2 font-mono text-[10px] text-white/60">
                          OFFLINE · 142B QR
                        </span>
                      </div>

                      {/* Phone B */}
                      <div className="flex w-36 flex-col items-center rounded-[26px] border border-white/20 bg-[#082219] p-4 shadow-xl">
                        <Smartphone
                          className={`h-5 w-5 ${forkMode ? "text-[#FF3B30]" : "text-[#E1FF04]"}`}
                        />
                        <span className="mt-1 font-mono text-[10px] font-bold text-white/80">
                          CITIZEN B
                        </span>
                        <div className="mt-3 rounded-xl bg-white p-2">
                          <QrCode className="h-12 w-12 text-[#0B2E22]" />
                        </div>
                        <span
                          className={`mt-2 font-mono text-[10px] ${
                            forkMode ? "text-[#FF6B63]" : "text-[#E1FF04]"
                          }`}
                        >
                          {forkMode ? "root: c4d9…" : "root: 8f2a…"}
                        </span>
                      </div>
                    </div>
                  </motion.div>
                )}

                {activeBeat === 3 && (
                  <motion.div
                    key="beat-3"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -12 }}
                    transition={{ duration: 0.35 }}
                    className="relative z-10 flex h-full min-h-[330px] flex-col items-center justify-center gap-6 px-2"
                  >
                    <div className="grid w-full max-w-lg grid-cols-3 gap-3 text-center">
                      <div className="rounded-2xl border border-white/12 bg-white/6 p-4">
                        <div className="font-display text-2xl font-extrabold text-[#14C8FF] sm:text-3xl">
                          1,00,000
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-white/65 uppercase">
                          Records
                        </div>
                      </div>
                      <div className="rounded-2xl border border-white/12 bg-white/6 p-4">
                        <div className="font-display text-2xl font-extrabold text-[#E1FF04] sm:text-3xl">
                          17
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-white/65 uppercase">
                          Hash Checks
                        </div>
                      </div>
                      <div className="rounded-2xl border border-[#E1FF04]/40 bg-[#E1FF04]/12 p-4">
                        <div className="font-display text-2xl font-extrabold text-[#E1FF04] sm:text-3xl">
                          0.24 ms
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-[#E1FF04]/85 uppercase">
                          Avg Verify
                        </div>
                      </div>
                    </div>

                    <div className="w-full max-w-lg space-y-3 rounded-2xl border border-white/12 bg-[#082219] p-5">
                      <div className="flex items-center justify-between font-mono text-xs">
                        <span className="text-[#14C8FF]">SAKSHI Proof Check</span>
                        <span className="font-bold text-[#E1FF04]">0.24 ms</span>
                      </div>
                      <div className="h-3 w-full overflow-hidden rounded-full bg-white/10">
                        <motion.div
                          initial={{ width: "0%" }}
                          animate={{ width: "4%" }}
                          transition={{ duration: 0.9, ease: "easeOut" }}
                          className="h-full min-w-[14px] rounded-full bg-[#E1FF04]"
                        />
                      </div>

                      <div className="mt-4 flex items-center justify-between font-mono text-xs">
                        <span className="text-white/60">2,000 ms Target Budget</span>
                        <span className="text-white/60">8,300× faster</span>
                      </div>
                      <div className="h-3 w-full overflow-hidden rounded-full bg-white/10">
                        <motion.div
                          initial={{ width: "0%" }}
                          animate={{ width: "100%" }}
                          transition={{ duration: 1.1, ease: "easeOut" }}
                          className="h-full rounded-full bg-white/25"
                        />
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
