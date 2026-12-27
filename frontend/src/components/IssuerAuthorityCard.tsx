"use client";

import React from "react";
import { Building2, CheckCircle2, KeyRound, MapPin, ShieldCheck, UserCheck } from "lucide-react";
import type { IssuerAuthority } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export interface IssuerAuthorityCardProps {
  authority: IssuerAuthority | null | undefined;
  issuedAt?: number | null;
  keyIdOverride?: string;
  variant?: "default" | "print";
  className?: string;
}

function formatIstTimestamp(ts: number | null | undefined): string {
  if (!ts) return "—";
  const ms = ts < 1e12 ? ts * 1000 : ts;
  try {
    return `${new Date(ms).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    })} IST`;
  } catch {
    return String(ts);
  }
}

export function IssuerAuthorityCard({
  authority,
  issuedAt,
  keyIdOverride,
  variant = "default",
  className = "",
}: IssuerAuthorityCardProps) {
  const { t } = useI18n();

  if (!authority) {
    return null;
  }

  const activeKeyId = keyIdOverride || authority.key_id || "—";
  const formattedTime = formatIstTimestamp(issuedAt);
  const isPrint = variant === "print";

  return (
    <section
      aria-label={t("issuer.sectionLabel")}
      className={`overflow-hidden border ${
        isPrint
          ? "rounded-2xl border-[#0B2E22]/25 bg-[#FAF9F6]"
          : "rounded-[24px] border-[#0B2E22]/12 bg-white shadow-[0_14px_34px_-24px_rgba(11,46,34,0.18)]"
      } ${className}`}
    >
      {/* Top Authority Header Strip */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 sm:px-5 ${
          isPrint
            ? "border-[#0B2E22]/15 bg-white"
            : "border-[#0B2E22]/8 bg-[#FAF9F6]"
        }`}
      >
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0B2E22] text-[#E1FF04]">
            <ShieldCheck className="h-3.5 w-3.5" />
          </div>
          <span className="font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-[#0B2E22]">
            {t("issuer.sectionLabel")}
          </span>
        </div>

        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-0.5 font-mono text-[10px] font-extrabold text-[#15803D]">
          <CheckCircle2 className="h-3 w-3" />
          {t("issuer.sealBadge")}
        </span>
      </div>

      {/* Main Sign-off Body + Official Circular Seal */}
      <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-[1fr_auto] sm:items-center sm:p-5">
        <div className="min-w-0 space-y-3">
          {/* Officer Name & Designation */}
          <div className="flex items-start gap-2.5">
            <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0B2E22]" />
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#0B2E22]/55">
                {t("issuer.signedBy")}
              </div>
              <div className="mt-0.5 text-sm font-extrabold leading-snug text-[#0B2E22]">
                {authority.officer_name}
                <span className="mx-1.5 font-normal text-[#0B2E22]/35">—</span>
                <span className="font-semibold text-[#0B2E22]/80">
                  {authority.designation}
                </span>
              </div>
            </div>
          </div>

          {/* Issuing Department */}
          <div className="flex items-start gap-2.5">
            <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0B2E22]/75" />
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#0B2E22]/55">
                {t("issuer.department")}
              </div>
              <div className="mt-0.5 text-xs font-bold leading-snug text-[#0B2E22]">
                {authority.department_full_name}
              </div>
            </div>
          </div>

          {/* Issuing Office & Full Street Address */}
          <div className="flex items-start gap-2.5">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#0B2E22]/55">
                {t("issuer.officeAddress")}
              </div>
              <div className="mt-0.5 text-xs font-bold leading-snug text-[#0B2E22]">
                {authority.office_name}
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-[#0B2E22]/72">
                {authority.office_address}
                {authority.location ? ` · ${authority.location}` : ""}
              </p>
            </div>
          </div>
        </div>

        {/* Authentic Circular e-Signed Stamp / Seal */}
        <div
          className={`flex shrink-0 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#15803D]/55 bg-emerald-50/75 px-4 py-3 text-center sm:w-[196px] ${
            isPrint ? "border-[#15803D]/70 bg-emerald-50/60" : ""
          }`}
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#15803D] bg-white text-[#15803D] shadow-xs">
            <CheckCircle2 className="h-6 w-6" />
          </div>

          <div className="mt-2 font-mono text-[9.5px] font-extrabold uppercase tracking-wider text-[#15803D]">
            {t("issuer.sealLine1")}
          </div>
          <div className="font-mono text-[9px] font-bold uppercase tracking-wider text-[#0B2E22]/75">
            {t("issuer.sealLine2")}
          </div>

          <div className="mt-2.5 w-full space-y-1 border-t border-[#15803D]/25 pt-2 text-[10px]">
            <div className="flex items-center justify-between gap-2 font-mono">
              <span className="text-[#0B2E22]/55">ID</span>
              <span className="font-extrabold text-[#0B2E22]">{authority.officer_id}</span>
            </div>
            <div className="flex items-center justify-between gap-1.5 font-mono">
              <KeyRound className="h-2.5 w-2.5 shrink-0 text-[#0B2E22]/55" />
              <span
                className="truncate font-bold text-[#0B2E22]"
                title={activeKeyId}
              >
                {activeKeyId}
              </span>
            </div>
            <div className="pt-0.5 font-mono text-[9.5px] font-semibold text-[#0B2E22]/65">
              {formattedTime}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default IssuerAuthorityCard;
