"use client";

import React, { useRef } from "react";
import { motion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";

export type SpotlightTone = "lime" | "cyan" | "emerald" | "crimson";
export type SpotlightVariant = "light" | "dark" | "stone";

export interface SpotlightBentoCardProps {
  children: React.ReactNode;
  variant?: SpotlightVariant;
  spotlightTone?: SpotlightTone;
  expandLabel?: string;
  onExpand?: () => void;
  className?: string;
  contentClassName?: string;
}

const VARIANT_CLASSES: Record<SpotlightVariant, string> = {
  light:
    "bg-white text-[#0B2E22] border border-[rgba(11,46,34,0.08)] shadow-[0_1px_2px_rgba(11,46,34,0.03),0_18px_40px_-24px_rgba(11,46,34,0.16)]",
  dark:
    "bg-[#0B2E22] text-white border border-white/10 shadow-[0_2px_6px_rgba(0,0,0,0.12),0_28px_60px_-24px_rgba(11,46,34,0.55)]",
  stone:
    "bg-[#E8EAE3] text-[#0B2E22] border border-[rgba(11,46,34,0.09)] shadow-[0_1px_2px_rgba(11,46,34,0.03),0_16px_34px_-22px_rgba(11,46,34,0.14)]",
};

const SPOTLIGHT_COLORS: Record<SpotlightTone, string> = {
  lime: "rgba(225, 255, 4, 0.24)",
  cyan: "rgba(20, 200, 255, 0.22)",
  emerald: "rgba(16, 185, 129, 0.18)",
  crimson: "rgba(255, 59, 48, 0.22)",
};

export function SpotlightBentoCard({
  children,
  variant = "light",
  spotlightTone = "lime",
  expandLabel,
  onExpand,
  className = "",
  contentClassName = "",
}: SpotlightBentoCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    el.style.setProperty("--mouse-x", `${x}px`);
    el.style.setProperty("--mouse-y", `${y}px`);
  };

  return (
    <motion.div
      ref={cardRef}
      onPointerMove={handlePointerMove}
      whileHover={{ y: -4 }}
      transition={{ type: "spring", stiffness: 320, damping: 26 }}
      style={
        {
          "--spotlight-color": SPOTLIGHT_COLORS[spotlightTone],
        } as React.CSSProperties
      }
      className={`sakshi-spotlight-card group relative overflow-hidden rounded-[28px] transition-shadow duration-300 hover:shadow-[0_26px_54px_-22px_rgba(11,46,34,0.28)] ${VARIANT_CLASSES[variant]} ${className}`}
    >
      {/* Non-interactive radial cursor spotlight overlay */}
      <div
        aria-hidden="true"
        className="sakshi-spotlight-layer absolute inset-0 z-0 rounded-[28px]"
      />

      {/* Optional Slate-style top-right Expand circular button */}
      {onExpand && (
        <button
          type="button"
          onClick={onExpand}
          aria-label={expandLabel ?? "Expand"}
          title={expandLabel ?? "Expand"}
          className={`absolute top-5 right-5 z-20 inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border transition-all duration-300 hover:scale-105 hover:rotate-12 focus-visible:outline-2 focus-visible:outline-offset-2 ${
            variant === "dark"
              ? "border-white/15 bg-white/10 text-[#E1FF04] hover:border-[#E1FF04] hover:bg-[#E1FF04] hover:text-[#0B2E22] focus-visible:outline-[#E1FF04]"
              : "border-[rgba(11,46,34,0.12)] bg-[#F1F2EE] text-[#0B2E22] hover:border-[#0B2E22] hover:bg-[#0B2E22] hover:text-[#E1FF04] focus-visible:outline-[#0B2E22]"
          }`}
        >
          <ArrowUpRight className="h-4 w-4 transition-transform duration-300" />
        </button>
      )}

      <div className={`relative z-10 h-full ${contentClassName}`}>{children}</div>
    </motion.div>
  );
}
