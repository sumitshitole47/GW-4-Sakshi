"use client";

import React, { useMemo } from "react";
import {
  CheckCircle2,
  GitCommitHorizontal,
  Info,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  UserCheck,
  WifiOff,
} from "lucide-react";
import { verifyKeyTrustAnchor } from "@/lib/trust-anchors";

export interface TrustReceiptTimelineProps {
  mode: "online" | "offline";
  origin: string;
  officerLabel?: string | null;
  issuerKeyId?: string | null;
  issuerSigOk?: boolean | null;
  leafIndex?: number | null;
  treeSize?: number | null;
  inclusionOk?: boolean | null;
  isLatestVersion?: boolean | null;
  isNotRevoked?: boolean | null;
  logPublicKeyHex?: string | null;
}

type StepTone = "ok" | "warn" | "bad" | "muted";

function toneClasses(tone: StepTone): string {
  switch (tone) {
    case "ok":
      return "border-emerald-200 bg-emerald-50/70 text-[#0B2E22]";
    case "warn":
      return "border-amber-200 bg-amber-50/70 text-amber-950";
    case "bad":
      return "border-[#FF3B30]/35 bg-[#FFF5F5] text-[#B42318]";
    default:
      return "border-[#0B2E22]/10 bg-[#FAF9F6] text-[#0B2E22]/75";
  }
}

export function TrustReceiptTimeline({
  mode,
  origin,
  officerLabel,
  issuerKeyId,
  issuerSigOk,
  leafIndex,
  treeSize,
  inclusionOk,
  isLatestVersion,
  isNotRevoked,
  logPublicKeyHex,
}: TrustReceiptTimelineProps) {
  const anchor = useMemo(() => {
    if (!origin || !logPublicKeyHex) return null;
    return verifyKeyTrustAnchor(origin, logPublicKeyHex);
  }, [origin, logPublicKeyHex]);

  const step1Tone: StepTone =
    issuerSigOk === false ? "bad" : issuerSigOk === true ? "ok" : "muted";
  const step2Tone: StepTone =
    inclusionOk === false ? "bad" : inclusionOk === true ? "ok" : "muted";

  let step3Tone: StepTone = "muted";
  let step3Value = "Not Checked Offline";
  if (mode === "online") {
    if (isNotRevoked === false) {
      step3Tone = "bad";
      step3Value = "Revoked";
    } else if (isLatestVersion === false) {
      step3Tone = "warn";
      step3Value = "Superseded (Old v)";
    } else if (isLatestVersion === true && isNotRevoked === true) {
      step3Tone = "ok";
      step3Value = "Confirmed Latest (SMT)";
    }
  }

  let step4Tone: StepTone = "muted";
  let step4Value = "No Key Available";
  if (anchor) {
    if (anchor.status === "BUILD_PINNED") {
      step4Tone = "ok";
      step4Value = "Build-Pinned";
    } else if (anchor.status === "TOFU_PINNED") {
      step4Tone = "ok";
      step4Value = "Browser TOFU";
    } else {
      step4Tone = "bad";
      step4Value = "Mismatch!";
    }
  }

  const steps: Array<{
    num: string;
    label: string;
    value: string;
    sub?: string;
    tone: StepTone;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      num: "1",
      label: "Officer Signed",
      value: officerLabel || (issuerSigOk === false ? "Invalid Sig" : "Verified Issuer"),
      sub: issuerKeyId || undefined,
      tone: step1Tone,
      icon: UserCheck,
    },
    {
      num: "2",
      label: "Public Log Inclusion",
      value:
        typeof leafIndex === "number" && typeof treeSize === "number"
          ? `Leaf #${leafIndex} / ${treeSize}`
          : "RFC 6962 Log",
      sub: inclusionOk === false ? "Proof failed" : inclusionOk === true ? "Merkle verified" : undefined,
      tone: step2Tone,
      icon: GitCommitHorizontal,
    },
    {
      num: "3",
      label: "Freshness / Revocation",
      value: step3Value,
      sub: mode === "offline" ? "Reconnect to refresh" : "256-bit SMT check",
      tone: step3Tone,
      icon: mode === "offline" ? WifiOff : step3Tone === "bad" ? ShieldX : step3Tone === "warn" ? ShieldAlert : CheckCircle2,
    },
    {
      num: "4",
      label: "Pinned Trust Anchor",
      value: step4Value,
      sub: origin,
      tone: step4Tone,
      icon: step4Tone === "bad" ? ShieldAlert : step4Tone === "ok" ? ShieldCheck : KeyRound,
    },
  ];

  return (
    <section
      aria-label="Trust Receipt Timeline"
      className="overflow-hidden rounded-[24px] border border-[#0B2E22]/10 bg-white shadow-[0_12px_30px_-24px_rgba(11,46,34,0.18)]"
    >
      <div className="grid grid-cols-1 gap-2 p-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((s) => {
          const Icon = s.icon;
          return (
            <div
              key={s.num}
              className={`flex min-w-0 items-start gap-2.5 rounded-2xl border px-3 py-2.5 ${toneClasses(s.tone)}`}
            >
              <span
                className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl ${
                  s.tone === "ok"
                    ? "bg-[#0B2E22] text-[#E1FF04]"
                    : s.tone === "bad"
                      ? "bg-[#FF3B30] text-white"
                      : s.tone === "warn"
                        ? "bg-amber-500 text-white"
                        : "bg-[#0B2E22]/10 text-[#0B2E22]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-mono text-[9.5px] font-bold uppercase tracking-wider opacity-65">
                  {s.num}. {s.label}
                </div>
                <div className="truncate text-xs font-extrabold">{s.value}</div>
                {s.sub && (
                  <div className="truncate font-mono text-[10px] opacity-65">{s.sub}</div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Honest Scope Strip */}
      <div className="flex items-start gap-2 border-t border-[#0B2E22]/8 bg-[#FAF9F6] px-4 py-2.5 text-[11px] leading-snug text-[#0B2E22]/75">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0B2E22]/60" />
        <p>
          <span className="font-extrabold text-[#0B2E22]">What this proves: </span>
          {mode === "online"
            ? "Proves cryptographic integrity, append-only log inclusion, and current non-revoked status against pinned public keys. Does not prevent false data entered before signing."
            : "Proves cryptographic authenticity at the checkpoint timestamp against pinned keys. Reconnect to verify whether the record was corrected or revoked after that timestamp."}
        </p>
      </div>
    </section>
  );
}

export default TrustReceiptTimeline;
