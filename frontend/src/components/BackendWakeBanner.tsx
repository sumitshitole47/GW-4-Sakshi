"use client";

import React from "react";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export interface BackendWakeBannerProps {
  status: "waking" | "failed";
  elapsedSec: number;
  onRetry: () => void;
  compact?: boolean;
}

export function BackendWakeBanner({
  status,
  elapsedSec,
  onRetry,
  compact = false,
}: BackendWakeBannerProps) {
  const { t } = useI18n();

  if (status === "failed") {
    return (
      <div
        role="alert"
        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FF3B30]/35 bg-[#FFF5F5] text-[#B42318] ${
          compact ? "px-3.5 py-2.5 text-xs" : "px-5 py-4 text-sm"
        }`}
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF3B30]" />
          <div>
            <p className="font-extrabold">{t("wake.failedTitle")}</p>
            <p className="mt-0.5 text-xs opacity-90">{t("wake.failedSubtitle")}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[#FF3B30] px-3.5 py-1.5 text-xs font-extrabold text-white transition hover:bg-[#d92d20]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {t("wake.retry")}
        </button>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#0B2E22]/15 bg-white text-[#0B2E22] shadow-xs ${
        compact ? "px-3.5 py-2.5 text-xs" : "px-5 py-3.5 text-sm"
      }`}
    >
      <div className="flex items-center gap-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0B2E22] text-[#E1FF04]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        </span>
        <div>
          <p className="font-extrabold leading-tight">{t("wake.title")}</p>
          <p className="text-[11px] font-medium text-[#0B2E22]/65">
            {t("wake.subtitle")}
          </p>
        </div>
      </div>
      <span className="shrink-0 rounded-full bg-[#F1F2EE] px-2.5 py-1 font-mono text-[11px] font-bold text-[#0B2E22]/75">
        {t("wake.elapsed", { sec: elapsedSec })}
      </span>
    </div>
  );
}

export default BackendWakeBanner;
