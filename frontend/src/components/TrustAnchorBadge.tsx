"use client";

import React, { useMemo } from "react";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { verifyKeyTrustAnchor } from "@/lib/trust-anchors";

export interface TrustAnchorBadgeProps {
  origin: string | null | undefined;
  publicKeyHex: string | null | undefined;
  dark?: boolean;
}

export function TrustAnchorBadge({
  origin,
  publicKeyHex,
  dark = false,
}: TrustAnchorBadgeProps) {
  const result = useMemo(() => {
    if (!origin || !publicKeyHex) return null;
    return verifyKeyTrustAnchor(origin, publicKeyHex);
  }, [origin, publicKeyHex]);

  if (!result) return null;

  if (result.status === "MISMATCH") {
    return (
      <span
        title={`Expected ${result.expectedHex?.slice(0, 12)}…, observed ${result.observedHex.slice(0, 12)}…`}
        className="inline-flex items-center gap-1.5 rounded-full bg-[#FF3B30] px-2.5 py-1 font-mono text-[10px] font-extrabold text-white shadow-sm"
      >
        <ShieldAlert className="h-3 w-3 shrink-0" />
        KEY ANCHOR MISMATCH!
      </span>
    );
  }

  if (result.status === "BUILD_PINNED") {
    return (
      <span
        title={`Matches NEXT_PUBLIC_PINNED_LOG_KEYS for ${origin}`}
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] font-bold ${
          dark
            ? "border border-[#E1FF04]/40 bg-[#E1FF04]/15 text-[#E1FF04]"
            : "border border-emerald-300 bg-emerald-50 text-[#15803D]"
        }`}
      >
        <ShieldCheck className="h-3 w-3 shrink-0" />
        Key Anchor: Build-Pinned
      </span>
    );
  }

  return (
    <span
      title={`Pinned locally in browser (TOFU) for ${origin}: ${result.observedHex.slice(0, 12)}…`}
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] font-bold ${
        dark
          ? "border border-[#14C8FF]/40 bg-[#14C8FF]/15 text-[#14C8FF]"
          : "border border-teal-300 bg-teal-50 text-teal-800"
      }`}
    >
      <ShieldCheck className="h-3 w-3 shrink-0" />
      Key Anchor: Browser-Pinned (TOFU)
    </span>
  );
}

export default TrustAnchorBadge;
