"use client";

import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ExternalLink,
  EyeOff,
  MapPin,
  ShieldAlert,
  X,
} from "lucide-react";
import type { GeoEvidencePayload } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export interface GeoEvidenceCardProps {
  evidence: GeoEvidencePayload | null | undefined;
  variant?: "default" | "print";
  className?: string;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(",");
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function formatCoords(lat: number, lng: number): string {
  const latDir = lat >= 0 ? "N" : "S";
  const lngDir = lng >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(4)}° ${latDir}, ${Math.abs(lng).toFixed(4)}° ${lngDir}`;
}

function formatIst(value: string): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return `${d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })} IST`;
}

export function GeoEvidenceCard({
  evidence,
  variant = "default",
  className = "",
}: GeoEvidenceCardProps) {
  const { t } = useI18n();
  const [hashState, setHashState] = useState<"checking" | "match" | "mismatch" | "none">("none");
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const imageUrl = evidence?.image_data_url ?? null;
  const expectedHash = evidence?.sha256_hex ?? "";
  const isLocked = Boolean(evidence?.locked) && !evidence?.shredded;
  const isShredded = Boolean(evidence?.shredded) || (!imageUrl && !isLocked);

  useEffect(() => {
    let cancelled = false;
    const verify = async () => {
      await Promise.resolve();
      if (cancelled) return;
      if (!evidence || isShredded || !imageUrl || !expectedHash) {
        setHashState("none");
        return;
      }
      setHashState("checking");
      try {
        const bytes = dataUrlToBytes(imageUrl);
        const copy = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(copy).set(bytes);
        const digest = await globalThis.crypto.subtle.digest("SHA-256", copy);
        const computed = bytesToHex(new Uint8Array(digest)).toLowerCase();
        if (!cancelled) {
          setHashState(computed === expectedHash.toLowerCase() ? "match" : "mismatch");
        }
      } catch {
        if (!cancelled) setHashState("mismatch");
      }
    };
    void verify();
    return () => {
      cancelled = true;
    };
  }, [evidence, expectedHash, imageUrl, isShredded]);

  if (!evidence) return null;

  const isPrint = variant === "print";
  const mapUrl = `https://www.openstreetmap.org/?mlat=${encodeURIComponent(
    String(evidence.lat)
  )}&mlon=${encodeURIComponent(String(evidence.lng))}#map=16/${encodeURIComponent(
    String(evidence.lat)
  )}/${encodeURIComponent(String(evidence.lng))}`;

  return (
    <>
      <section
        aria-label={t("geo.cardTitle")}
        className={`overflow-hidden border ${
          isPrint
            ? "rounded-2xl border-[#0B2E22]/20 bg-[#FAF9F6]"
            : "rounded-[24px] border-[#0B2E22]/12 bg-white shadow-[0_14px_34px_-24px_rgba(11,46,34,0.18)]"
        } ${className}`}
      >
        {/* Header Bar */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 sm:px-5 ${
            isPrint ? "border-[#0B2E22]/15 bg-white" : "border-[#0B2E22]/8 bg-[#FAF9F6]"
          }`}
        >
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0B2E22] text-[#E1FF04]">
              <Camera className="h-3.5 w-3.5" />
            </div>
            <span className="font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-[#0B2E22]">
              {t("geo.cardTitle")}
            </span>
          </div>

          {!isShredded && !isLocked && hashState === "match" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-extrabold text-[#15803D]">
              <CheckCircle2 className="h-3 w-3" />
              {t("geo.hashVerifiedBadge")}
            </span>
          )}
          {!isShredded && !isLocked && hashState === "mismatch" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#FF3B30] px-2.5 py-0.5 font-mono text-[10px] font-extrabold text-white">
              <ShieldAlert className="h-3 w-3" />
              {t("geo.hashMismatchBadge")}
            </span>
          )}
          {isLocked && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#0B2E22]/10 px-2.5 py-0.5 font-mono text-[10px] font-extrabold text-[#0B2E22]">
              <EyeOff className="h-3 w-3" />
              Locked · Holder Token Required
            </span>
          )}
          {isShredded && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 font-mono text-[10px] font-extrabold text-amber-900">
              <EyeOff className="h-3 w-3" />
              {t("geo.shreddedBadge")}
            </span>
          )}
        </div>

        {/* Body */}
        <div
          className={`grid grid-cols-1 gap-3.5 p-4 sm:items-center ${
            isPrint
              ? "sm:grid-cols-[92px_1fr] sm:p-3.5"
              : "sm:grid-cols-[156px_1fr] sm:p-5"
          }`}
        >
          {isShredded ? (
            <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-amber-400 bg-amber-50 p-2 text-center text-amber-800 sm:h-28">
              <EyeOff className="h-6 w-6" />
            </div>
          ) : isLocked ? (
            <div className="flex h-24 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[#0B2E22]/25 bg-[#FAF9F6] p-2 text-center text-[#0B2E22]/65 sm:h-28">
              <EyeOff className="h-5 w-5" />
              <span className="text-[10px] font-bold">Photo Locked</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => !isPrint && setLightboxOpen(true)}
              className={`group relative overflow-hidden rounded-xl border border-[#0B2E22]/15 bg-[#F1F2EE] ${
                isPrint ? "h-20 cursor-default" : "h-32 cursor-zoom-in sm:h-28"
              }`}
              title={isPrint ? undefined : t("geo.expandPhoto")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl ?? ""}
                alt="Officer-attested geo-evidence photo"
                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
            </button>
          )}

          <div className="min-w-0 space-y-2">
            {isShredded && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-950">
                {t("geo.shreddedNotice")}
              </div>
            )}
            {isLocked && (
              <div className="rounded-xl border border-[#0B2E22]/12 bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#0B2E22]/75">
                Photo bytes stay encrypted inside the vault until the citizen&apos;s QR holder token or issuing officer unlocks this record. Public SHA-256 commitment remains verifiable below.
              </div>
            )}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="inline-flex items-center gap-1 font-extrabold text-[#0B2E22]">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#15803D]" />
                {formatCoords(evidence.lat, evidence.lng)}
              </span>

              {evidence.accuracy_m !== null && evidence.accuracy_m !== undefined && (
                <span className="font-mono text-[10.5px] font-semibold text-[#0B2E22]/55">
                  ±{evidence.accuracy_m}m
                </span>
              )}

              {!isPrint && (
                <a
                  href={mapUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-[#0B2E22]/12 bg-[#FAF9F6] px-2 py-0.5 text-[10.5px] font-bold text-[#0B2E22] hover:bg-[#0B2E22] hover:text-[#E1FF04]"
                >
                  {t("geo.viewOnMap")}
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-semibold text-[#0B2E22]/75">
              {evidence.location_label && <span>{evidence.location_label}</span>}
              <span className="font-mono text-[10.5px] text-[#0B2E22]/55">
                {formatIst(evidence.captured_at)}
              </span>
            </div>

            <div className="truncate font-mono text-[10.5px] text-[#0B2E22]/70">
              <span className="font-bold text-[#0B2E22]/55">SHA-256: </span>
              <span title={evidence.sha256_hex}>
                {evidence.sha256_hex.slice(0, 20)}…{evidence.sha256_hex.slice(-12)}
              </span>
            </div>

            {!isPrint && (
              <p className="flex items-start gap-1.5 rounded-xl border border-[#0B2E22]/8 bg-[#FAF9F6] px-2.5 py-1.5 text-[10.5px] leading-snug text-[#0B2E22]/65">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-600" />
                <span>{t("geo.trustBoundary")}</span>
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Fullscreen Lightbox */}
      <AnimatePresence>
        {lightboxOpen && !isShredded && imageUrl && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightboxOpen(false)}
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="relative max-h-[90vh] max-w-3xl overflow-hidden rounded-2xl bg-[#0B2E22] p-2 shadow-2xl"
            >
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                aria-label={t("common.close")}
                className="absolute top-3 right-3 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-black/60 text-white hover:bg-[#E1FF04] hover:text-[#0B2E22]"
              >
                <X className="h-4 w-4" />
              </button>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl}
                alt="Expanded officer-attested geo-evidence photo"
                className="max-h-[82vh] w-auto rounded-xl object-contain"
              />
              <div className="px-2 pt-2 text-center font-mono text-[11px] text-[#E1FF04]">
                {formatCoords(evidence.lat, evidence.lng)} · {evidence.location_label} · SHA-256{" "}
                {evidence.sha256_hex.slice(0, 16)}…
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

export default GeoEvidenceCard;
