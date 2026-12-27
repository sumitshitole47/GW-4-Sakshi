"use client";

import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

export interface KineticHeadlineProps {
  prefix: string;
  phrases: string[];
  intervalMs?: number;
  className?: string;
}

export function KineticHeadline({
  prefix,
  phrases,
  intervalMs = 2800,
  className = "",
}: KineticHeadlineProps) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const safePhrases = phrases.length > 0 ? phrases : ["without trusting the server"];
  const activePhrase = safePhrases[index % safePhrases.length];

  useEffect(() => {
    if (paused || safePhrases.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % safePhrases.length);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [paused, safePhrases.length, intervalMs]);

  return (
    <h1
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`font-display text-[clamp(2.5rem,5.2vw,4.6rem)] font-extrabold leading-[0.98] tracking-[-0.04em] text-[#0B2E22] ${className}`}
    >
      <span className="block">{prefix}</span>
      <span className="mt-2.5 inline-flex min-h-[1.22em] items-center">
        <span className="relative inline-flex overflow-hidden rounded-[22px] border border-[#0B2E22]/10 bg-[#E1FF04] px-4 py-1.5 text-[#0B2E22] shadow-[0_14px_34px_-16px_rgba(225,255,4,0.8)]">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={activePhrase}
              initial={{ y: "65%", opacity: 0, rotateX: -28 }}
              animate={{ y: "0%", opacity: 1, rotateX: 0 }}
              exit={{ y: "-65%", opacity: 0, rotateX: 28 }}
              transition={{ type: "spring", stiffness: 320, damping: 26, mass: 0.7 }}
              className="inline-block origin-center text-[0.76em] leading-[1.12] tracking-[-0.03em]"
            >
              {activePhrase}
            </motion.span>
          </AnimatePresence>
        </span>
      </span>
    </h1>
  );
}
