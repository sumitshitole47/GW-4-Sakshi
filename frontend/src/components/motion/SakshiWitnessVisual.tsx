"use client";

import React, { useRef, useState } from "react";
import { motion, useMotionValue, useSpring } from "framer-motion";
import { Pause, Play } from "lucide-react";

export type WitnessStatus = "HEALTHY" | "VERIFYING" | "TAMPER_ALERT";

export interface SakshiWitnessVisualProps {
  status?: WitnessStatus;
  logSize?: number;
  className?: string;
}

const STATUS_THEME: Record<
  WitnessStatus,
  {
    primary: string;
    secondary: string;
    ring: string;
    pupil: string;
    aura: string;
    badgeBg: string;
    badgeText: string;
    label: string;
  }
> = {
  HEALTHY: {
    primary: "#E1FF04",
    secondary: "#10B981",
    ring: "rgba(225, 255, 4, 0.35)",
    pupil: "#E1FF04",
    aura: "radial-gradient(circle, rgba(225,255,4,0.22) 0%, rgba(16,185,129,0.14) 42%, transparent 72%)",
    badgeBg: "bg-[#E1FF04]/15 border-[#E1FF04]/40",
    badgeText: "text-[#E1FF04]",
    label: "WITNESS ACTIVE",
  },
  VERIFYING: {
    primary: "#14C8FF",
    secondary: "#E1FF04",
    ring: "rgba(20, 200, 255, 0.45)",
    pupil: "#14C8FF",
    aura: "radial-gradient(circle, rgba(20,200,255,0.28) 0%, rgba(225,255,4,0.12) 45%, transparent 72%)",
    badgeBg: "bg-[#14C8FF]/15 border-[#14C8FF]/45",
    badgeText: "text-[#14C8FF]",
    label: "SCANNING MERKLE",
  },
  TAMPER_ALERT: {
    primary: "#FF3B30",
    secondary: "#FF9F0A",
    ring: "rgba(255, 59, 48, 0.55)",
    pupil: "#FF3B30",
    aura: "radial-gradient(circle, rgba(255,59,48,0.34) 0%, rgba(255,59,48,0.12) 45%, transparent 72%)",
    badgeBg: "bg-[#FF3B30]/20 border-[#FF3B30]/55",
    badgeText: "text-[#FF6B63]",
    label: "TAMPER DETECTED",
  },
};

export function SakshiWitnessVisual({
  status = "HEALTHY",
  logSize = 10,
  className = "",
}: SakshiWitnessVisualProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [paused, setPaused] = useState(false);

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const pupilX = useSpring(rawX, { stiffness: 260, damping: 20, mass: 0.3 });
  const pupilY = useSpring(rawY, { stiffness: 260, damping: 20, mass: 0.3 });

  const theme = STATUS_THEME[status];
  const isAlert = status === "TAMPER_ALERT";
  const isVerifying = status === "VERIFYING";

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!containerRef.current || paused) return;
    const rect = containerRef.current.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    rawX.set(Math.max(-1, Math.min(1, nx)) * 10);
    rawY.set(Math.max(-1, Math.min(1, ny)) * 7);
  };

  const handlePointerLeave = () => {
    setHovered(false);
    rawX.set(0);
    rawY.set(0);
  };

  const orbitDuration = paused ? 0 : hovered ? 8 : isVerifying ? 6 : isAlert ? 10 : 22;

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={handlePointerLeave}
      className={`relative flex h-full w-full items-center justify-center select-none ${className}`}
    >
      {/* Ambient radial glow */}
      <motion.div
        aria-hidden="true"
        animate={
          paused
            ? { opacity: 0.85, scale: 1 }
            : isAlert
              ? { opacity: [0.65, 1, 0.65], scale: [0.96, 1.08, 0.96] }
              : { opacity: [0.7, 0.95, 0.7], scale: [0.98, 1.04, 0.98] }
        }
        transition={{
          duration: isAlert ? 1.6 : 4,
          repeat: paused ? 0 : Infinity,
          ease: "easeInOut",
        }}
        style={{ background: theme.aura }}
        className="pointer-events-none absolute inset-4 rounded-full blur-2xl"
      />

      {/* WCAG 2.2.2 Pause/Play control for ambient motion */}
      <button
        type="button"
        onClick={() => setPaused((p) => !p)}
        aria-label={paused ? "Play ambient animation" : "Pause ambient animation"}
        title={paused ? "Play animation" : "Pause animation"}
        className="absolute right-3 bottom-3 z-30 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/8 text-white/75 backdrop-blur-md transition hover:border-[#E1FF04]/50 hover:text-[#E1FF04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E1FF04]"
      >
        {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
      </button>

      {/* Main Rive-style interactive SVG centerpiece */}
      <motion.svg
        viewBox="0 0 360 360"
        className="relative z-10 h-full w-full max-w-[340px] overflow-visible"
        role="img"
        aria-label="Sakshi Cryptographic Witness Shield"
        animate={
          isAlert && !paused
            ? { x: [0, -3, 3, -2, 2, 0] }
            : { x: 0 }
        }
        transition={
          isAlert && !paused
            ? { duration: 0.75, repeat: Infinity, repeatDelay: 1.8 }
            : { duration: 0.3 }
        }
      >
        <defs>
          <linearGradient id="sakshiShieldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={theme.primary} stopOpacity="0.95" />
            <stop offset="55%" stopColor={theme.secondary} stopOpacity="0.82" />
            <stop offset="100%" stopColor="#14C8FF" stopOpacity="0.7" />
          </linearGradient>
          <linearGradient id="sakshiShieldFill" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#124231" />
            <stop offset="100%" stopColor="#071F17" />
          </linearGradient>
          <radialGradient id="sakshiEyeGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={theme.primary} stopOpacity="0.9" />
            <stop offset="60%" stopColor={theme.secondary} stopOpacity="0.35" />
            <stop offset="100%" stopColor={theme.secondary} stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Outer pulsing radar rings (alert or verifying) */}
        {!paused && (isAlert || isVerifying) && (
          <>
            <motion.circle
              cx="180"
              cy="180"
              r="112"
              fill="none"
              stroke={theme.primary}
              strokeWidth="1.5"
              initial={{ scale: 0.85, opacity: 0.7 }}
              animate={{ scale: 1.38, opacity: 0 }}
              transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }}
              style={{ transformOrigin: "180px 180px" }}
            />
            <motion.circle
              cx="180"
              cy="180"
              r="112"
              fill="none"
              stroke={theme.secondary}
              strokeWidth="1.2"
              initial={{ scale: 0.85, opacity: 0.6 }}
              animate={{ scale: 1.38, opacity: 0 }}
              transition={{ duration: 1.8, delay: 0.7, repeat: Infinity, ease: "easeOut" }}
              style={{ transformOrigin: "180px 180px" }}
            />
          </>
        )}

        {/* Dashed Merkle orbit ring 1 (clockwise) */}
        <motion.g
          animate={paused ? { rotate: 0 } : { rotate: 360 }}
          transition={
            paused
              ? { duration: 0.2 }
              : { duration: orbitDuration, repeat: Infinity, ease: "linear" }
          }
          style={{ transformOrigin: "180px 180px" }}
        >
          <circle
            cx="180"
            cy="180"
            r="142"
            fill="none"
            stroke="rgba(255,255,255,0.14)"
            strokeWidth="1.2"
            strokeDasharray="4 9"
          />
          <circle cx="180" cy="38" r="6" fill={theme.primary} />
          <circle cx="322" cy="180" r="4.5" fill="#14C8FF" />
          <circle cx="180" cy="322" r="5" fill={theme.secondary} />
          <circle cx="38" cy="180" r="4.5" fill="#FFFFFF" fillOpacity="0.8" />
        </motion.g>

        {/* Inner Merkle orbit ring 2 (counter-clockwise) */}
        <motion.g
          animate={paused ? { rotate: 0 } : { rotate: -360 }}
          transition={
            paused
              ? { duration: 0.2 }
              : {
                  duration: paused ? 0 : orbitDuration * 0.72,
                  repeat: Infinity,
                  ease: "linear",
                }
          }
          style={{ transformOrigin: "180px 180px" }}
        >
          <circle
            cx="180"
            cy="180"
            r="112"
            fill="none"
            stroke={theme.ring}
            strokeWidth="1.5"
            strokeDasharray="42 18 10 18"
          />
          <rect
            x="175"
            y="63"
            width="10"
            height="10"
            rx="3"
            fill="#14C8FF"
            transform="rotate(45 180 68)"
          />
          <circle cx="277" cy="236" r="4" fill={theme.primary} />
        </motion.g>

        {/* Hover-revealed micro node labels */}
        <motion.g
          initial={false}
          animate={{ opacity: hovered ? 1 : 0.65, scale: hovered ? 1.02 : 1 }}
          transition={{ duration: 0.25 }}
          style={{ transformOrigin: "180px 180px" }}
          className="font-mono"
        >
          <g transform="translate(22, 52)">
            <rect
              width="82"
              height="24"
              rx="12"
              fill="rgba(7,31,23,0.92)"
              stroke={hovered ? theme.primary : "rgba(255,255,255,0.22)"}
              strokeWidth="1"
            />
            <circle cx="13" cy="12" r="3" fill={theme.primary} />
            <text x="22" y="16" fontSize="9.5" fill="#FFFFFF" fontWeight="600">
              0x00 Leaf
            </text>
          </g>

          <g transform="translate(256, 62)">
            <rect
              width="82"
              height="24"
              rx="12"
              fill="rgba(7,31,23,0.92)"
              stroke={hovered ? "#14C8FF" : "rgba(255,255,255,0.22)"}
              strokeWidth="1"
            />
            <circle cx="13" cy="12" r="3" fill="#14C8FF" />
            <text x="22" y="16" fontSize="9.5" fill="#FFFFFF" fontWeight="600">
              Ed25519
            </text>
          </g>

          <g transform="translate(242, 286)">
            <rect
              width="84"
              height="24"
              rx="12"
              fill="rgba(7,31,23,0.92)"
              stroke={hovered ? theme.primary : "rgba(255,255,255,0.22)"}
              strokeWidth="1"
            />
            <circle cx="13" cy="12" r="3" fill={theme.primary} />
            <text x="22" y="16" fontSize="9.5" fill="#FFFFFF" fontWeight="600">
              142B QR
            </text>
          </g>

          <g transform="translate(26, 278)">
            <rect
              width="82"
              height="24"
              rx="12"
              fill="rgba(7,31,23,0.92)"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1"
            />
            <circle cx="13" cy="12" r="3" fill={theme.secondary} />
            <text x="22" y="16" fontSize="9.5" fill="#FFFFFF" fontWeight="600">
              #{logSize} Root
            </text>
          </g>
        </motion.g>

        {/* Central layered geometric Witness Shield */}
        <motion.g
          animate={
            paused
              ? { scale: 1 }
              : isAlert
                ? { scale: [1, 1.03, 1] }
                : { scale: [1, 1.015, 1] }
          }
          transition={{ duration: isAlert ? 1.4 : 3.6, repeat: paused ? 0 : Infinity, ease: "easeInOut" }}
          style={{ transformOrigin: "180px 180px" }}
        >
          {/* Outer shield silhouette */}
          <path
            d="M180 86 L252 114 V178 C252 229 220 264 180 282 C140 264 108 229 108 178 V114 Z"
            fill="url(#sakshiShieldFill)"
            stroke="url(#sakshiShieldGrad)"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />

          {/* Inner faceted shield frame */}
          <path
            d="M180 100 L239 123 V176 C239 218 212 248 180 265 C148 248 121 218 121 176 V123 Z"
            fill="none"
            stroke="rgba(255,255,255,0.14)"
            strokeWidth="1.2"
          />

          {/* Subtle Merkle spine inside shield */}
          <path
            d="M180 112 V146 M180 214 V250 M152 226 L180 206 L208 226"
            fill="none"
            stroke={theme.primary}
            strokeOpacity="0.4"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <circle cx="152" cy="226" r="3" fill="#14C8FF" fillOpacity="0.85" />
          <circle cx="208" cy="226" r="3" fill={theme.primary} fillOpacity="0.85" />
          <circle cx="180" cy="250" r="3" fill={theme.secondary} fillOpacity="0.9" />

          {/* Cryptographic Eye Outline */}
          <path
            d="M132 178 C148 148, 212 148, 228 178 C212 208, 148 208, 132 178 Z"
            fill="#071B14"
            stroke={theme.primary}
            strokeWidth="2"
            strokeLinejoin="round"
          />

          {/* Horizontal scan beam (cyan when verifying or subtle ambient) */}
          {!paused && (
            <motion.line
              x1="138"
              x2="222"
              y1="178"
              y2="178"
              stroke={isAlert ? "#FF3B30" : "#14C8FF"}
              strokeWidth={isVerifying ? "2.5" : "1.2"}
              strokeOpacity={isVerifying ? "0.95" : "0.45"}
              animate={{ y1: [160, 196, 160], y2: [160, 196, 160] }}
              transition={{
                duration: isVerifying ? 1.1 : 3.4,
                repeat: Infinity,
                ease: "easeInOut",
              }}
            />
          )}

          {/* Cursor-tracking iris & pupil reticle */}
          <motion.g style={{ x: pupilX, y: pupilY }}>
            <circle cx="180" cy="178" r="24" fill="url(#sakshiEyeGlow)" />
            <circle
              cx="180"
              cy="178"
              r="15"
              fill="#0B2E22"
              stroke={theme.pupil}
              strokeWidth="2"
            />
            <circle
              cx="180"
              cy="178"
              r="10"
              fill="none"
              stroke={isAlert ? "#FF3B30" : "#14C8FF"}
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <circle cx="180" cy="178" r="5.5" fill={theme.pupil} />
            <circle cx="183" cy="175" r="1.8" fill="#FFFFFF" />
          </motion.g>
        </motion.g>
      </motion.svg>

      {/* Top status chip inside stage */}
      <div
        className={`pointer-events-none absolute top-3 left-3 z-20 inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-[10px] font-bold tracking-wider uppercase backdrop-blur-md ${theme.badgeBg} ${theme.badgeText}`}
      >
        <span
          className={`h-2 w-2 rounded-full ${
            isAlert
              ? "bg-[#FF3B30]"
              : isVerifying
                ? "bg-[#14C8FF]"
                : "bg-[#E1FF04]"
          } ${!paused ? "animate-pulse" : ""}`}
        />
        {theme.label}
      </div>
    </div>
  );
}
