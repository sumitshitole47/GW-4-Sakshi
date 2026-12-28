"use client";

import React from "react";
import { Loader2, Lock, QrCode } from "lucide-react";
import { formatFieldLabel } from "@/lib/format";

export interface PrivacyLockCardProps {
  tokenInput: string;
  onTokenInputChange: (value: string) => void;
  onUnlock: (token: string) => void;
  onDemoUnlock?: () => void;
  isDemoSeeded?: boolean;
  busy?: boolean;
  error?: string | null;
  fieldHashes?: Record<string, string>;
  compact?: boolean;
}

export function PrivacyLockCard({
  tokenInput,
  onTokenInputChange,
  onUnlock,
  onDemoUnlock,
  isDemoSeeded = false,
  busy = false,
  error = null,
  fieldHashes,
  compact = false,
}: PrivacyLockCardProps) {
  const hashEntries = fieldHashes ? Object.entries(fieldHashes) : [];

  return (
    <div
      className={`space-y-3 rounded-2xl border border-[#0B2E22]/15 bg-[#FAF9F6] ${
        compact ? "p-4" : "p-4 sm:p-5"
      }`}
    >
      <div className="flex items-start gap-3">
        <div
          className={`flex shrink-0 items-center justify-center rounded-xl bg-[#0B2E22] text-[#E1FF04] ${
            compact ? "h-9 w-9" : "h-10 w-10"
          }`}
        >
          <Lock className={compact ? "h-4.5 w-4.5" : "h-5 w-5"} />
        </div>
        <div>
          <h3 className="font-display text-sm font-extrabold text-[#0B2E22]">
            Citizen Privacy Lock Active — Public Proof Verified Without Exposing PII
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-[#0B2E22]/70">
            Zero personal data in the public log; encrypted vault fields require the
            citizen&apos;s QR holder token or issuing officer.
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={tokenInput}
          onChange={(e) => onTokenInputChange(e.target.value)}
          placeholder="Paste citizen QR holder token (h=…)"
          aria-label="Citizen QR holder token"
          className="flex-1 rounded-full border border-[#0B2E22]/15 bg-white px-4 py-2 font-mono text-xs font-semibold text-[#0B2E22] placeholder:text-[#0B2E22]/40 focus:border-[#0B2E22] focus:outline-none"
        />
        <button
          type="button"
          disabled={busy || !tokenInput.trim()}
          onClick={() => onUnlock(tokenInput)}
          className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#0B2E22] px-4 py-2 text-xs font-extrabold text-[#E1FF04] transition hover:bg-[#144333] disabled:opacity-50"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Lock className="h-3.5 w-3.5" />
          )}
          Unlock Fields
        </button>
      </div>

      {isDemoSeeded && onDemoUnlock && (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <button
            type="button"
            disabled={busy}
            onClick={onDemoUnlock}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#E1FF04] px-3.5 py-1.5 text-xs font-extrabold text-[#0B2E22] transition hover:bg-[#0B2E22] hover:text-[#E1FF04] disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <QrCode className="h-3.5 w-3.5" />
            )}
            Simulate Citizen Presenting QR Token (Demo)
          </button>
          {!compact && (
            <span className="text-[10.5px] font-medium text-[#0B2E22]/55">
              Synthetic seeded records only
            </span>
          )}
        </div>
      )}

      {error && <p className="text-xs font-bold text-[#B42318]">{error}</p>}

      {hashEntries.length > 0 && (
        <div className="border-t border-[#0B2E22]/8 pt-3">
          <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#0B2E22]/55">
            Public Salted Field Commitments ({hashEntries.length} hashed, 0 bytes
            plaintext)
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {hashEntries.map(([k, h]) => (
              <span
                key={k}
                title={h}
                className="rounded-full border border-[#0B2E22]/10 bg-white px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#0B2E22]/75"
              >
                {formatFieldLabel(k)}: {h.slice(0, 8)}…
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default PrivacyLockCard;
