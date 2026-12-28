"use client";

import React, { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { QRCodeSVG } from "qrcode.react";
import {
  ExternalLink,
  EyeOff,
  Printer,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  X,
} from "lucide-react";
import type { RecordProofResponse } from "@/lib/api";
import { useDeptLabel, useI18n } from "@/lib/i18n";
import { buildVerifyQrUrl } from "@/lib/qr-link";
import { IssuerAuthorityCard } from "@/components/IssuerAuthorityCard";
import { GeoEvidenceCard } from "@/components/GeoEvidenceCard";
import { MagneticButton } from "@/components/motion/MagneticButton";

export interface PrintableCertificateProps {
  open: boolean;
  onClose: () => void;
  proof: RecordProofResponse | null;
  verdictTone: "emerald" | "amber" | "crimson";
  holderToken?: string | null;
}

function truncateHash(hex: string | null | undefined, head = 12, tail = 10): string {
  if (!hex) return "—";
  if (hex.length <= head + tail + 3) return hex;
  return `${hex.slice(0, head)}…${hex.slice(-tail)}`;
}

function formatFieldLabel(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatTimestamp(ts: number | null | undefined): string {
  if (!ts) return "—";
  const ms = ts < 1e12 ? ts * 1000 : ts;
  return new Date(ms).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function PrintableCertificate({
  open,
  onClose,
  proof,
  verdictTone,
  holderToken,
}: PrintableCertificateProps) {
  const { t } = useI18n();
  const deptLabel = useDeptLabel(proof?.dept ?? "");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const statusKey = proof ? `status.${proof.status}` : "";
  const localizedStatus =
    proof && t(statusKey) !== statusKey ? t(statusKey) : proof?.status ?? "—";

  const badgeLabel =
    verdictTone === "emerald"
      ? t("cert.verifiedBadge")
      : verdictTone === "amber"
        ? t("cert.oldBadge")
        : t("cert.revokedBadge");

  const handlePrint = () => {
    window.print();
  };

  const verifyUrl = proof
    ? buildVerifyQrUrl({
        recordId: proof.record_id,
        version: proof.version,
        checkpointPayload: proof.checkpoint.qr_payload,
        holderToken: holderToken || undefined,
      })
    : "";

  return (
    <AnimatePresence>
      {open && proof && (
        <motion.div
          key="cert-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0B2E22]/55 p-3 backdrop-blur-sm sm:p-6"
          onClick={onClose}
        >
          <motion.div
            key="cert-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sakshi-cert-modal-title"
            initial={{ opacity: 0, scale: 0.96, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ type: "spring", stiffness: 360, damping: 30 }}
            className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-[28px] border border-[#0B2E22]/15 bg-[#F1F2EE] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Action Header (hidden during print) */}
            <div className="sakshi-no-print flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#0B2E22] px-5 py-4 text-white">
              <div className="min-w-0">
                <h3
                  id="sakshi-cert-modal-title"
                  className="font-display text-base font-extrabold tracking-tight"
                >
                  {t("cert.modalTitle")}
                </h3>
                <p className="text-xs text-white/70">{t("cert.modalSubtitle")}</p>
              </div>

              <div className="flex items-center gap-2">
                <MagneticButton
                  variant="lime"
                  size="sm"
                  hideIcon
                  onClick={handlePrint}
                >
                  <Printer className="h-3.5 w-3.5" />
                  {t("cert.printAction")}
                </MagneticButton>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t("drawer.close")}
                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Preview Stage */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <article
                id="sakshi-printable-certificate"
                className="mx-auto w-full max-w-[740px] overflow-hidden rounded-[24px] border-2 border-[#0B2E22] bg-white text-[#0B2E22] shadow-[0_24px_60px_-28px_rgba(11,46,34,0.28)]"
              >
                {/* Top Civic Accent Stripe */}
                <div className="flex h-2 w-full">
                  <div className="flex-1 bg-[#0B2E22]" />
                  <div className="w-28 bg-[#E1FF04]" />
                  <div className="w-16 bg-[#14C8FF]" />
                </div>

                {/* Subtle Civic Registry Header Strip */}
                <div className="border-b border-[#0B2E22]/12 bg-[#FAF9F6] px-6 py-1.5 text-center font-mono text-[10px] font-bold tracking-[0.1em] text-[#0B2E22]/70 uppercase">
                  {t("verifyPage.footerNote")}
                </div>

                <div className={proof.geo_evidence ? "space-y-3.5 p-5 sm:p-6" : "space-y-5 p-6 sm:p-7"}>
                  {/* Certificate Masthead */}
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#0B2E22]/12 pb-4">
                    <div className="flex items-start gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#0B2E22] text-[#E1FF04]">
                        <ShieldCheck className="h-6 w-6" />
                      </div>
                      <div>
                        <div className="flex items-baseline gap-2">
                          <span className="font-display text-xl font-extrabold tracking-tight text-[#0B2E22]">
                            {t("brand.title")}
                          </span>
                          <span className="font-devanagari text-sm font-bold text-[#0B2E22]/70">
                            {t("brand.native")}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs font-medium text-[#0B2E22]/65">
                          {t("cert.subtitle")}
                        </p>
                      </div>
                    </div>

                    <div
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-extrabold ${
                        verdictTone === "emerald"
                          ? "bg-[#0B2E22] text-[#E1FF04]"
                          : verdictTone === "amber"
                            ? "bg-amber-100 text-amber-900"
                            : "bg-[#FF3B30] text-white"
                      }`}
                    >
                      {verdictTone === "emerald" ? (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      ) : verdictTone === "amber" ? (
                        <ShieldAlert className="h-3.5 w-3.5" />
                      ) : (
                        <ShieldX className="h-3.5 w-3.5" />
                      )}
                      {badgeLabel}
                    </div>
                  </div>

                  {/* Metadata Summary Strip */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-12">
                    <div className="rounded-xl border border-[#0B2E22]/10 bg-[#FAF9F6] px-3 py-2.5 sm:col-span-3">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#0B2E22]/55">
                        {t("common.department")}
                      </div>
                      <div className="mt-0.5 text-xs font-extrabold text-[#0B2E22]">
                        {deptLabel}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#0B2E22]/10 bg-[#FAF9F6] px-3 py-2.5 sm:col-span-4">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#0B2E22]/55">
                        {t("common.recordId")}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] font-extrabold whitespace-nowrap text-[#0B2E22]">
                        {proof.record_id}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#0B2E22]/10 bg-[#FAF9F6] px-3 py-2.5 sm:col-span-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#0B2E22]/55">
                        {t("common.version")} / {t("common.status")}
                      </div>
                      <div className="mt-0.5 text-xs font-extrabold text-[#0B2E22]">
                        v{proof.version} · {localizedStatus}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#0B2E22]/10 bg-[#FAF9F6] px-3 py-2.5 sm:col-span-3">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#0B2E22]/55">
                        {t("cert.issuedAtLabel")}
                      </div>
                      <div className="mt-0.5 text-[11px] font-bold text-[#0B2E22]">
                        {formatTimestamp(proof.entry.at)}
                      </div>
                    </div>
                  </div>

                  {/* Official Verified Fields OR DPDP Shredded Notice */}
                  <div>
                    {proof.is_shredded ? (
                      <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4">
                        <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                        <div>
                          <div className="text-xs font-extrabold text-amber-950">
                            {t("cert.shreddedTitle")}
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-amber-900">
                            {t("cert.shreddedBody")}
                          </p>
                        </div>
                      </div>
                    ) : proof.fields && Object.keys(proof.fields).length > 0 ? (
                      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {Object.entries(proof.fields)
                          .filter(
                            ([k]) =>
                              !(
                                proof.geo_evidence &&
                                (k === "evidence_photo_sha256" || k === "evidence_geo")
                              )
                          )
                          .map(([k, v]) => (
                            <div
                              key={k}
                              className="rounded-xl border border-[#0B2E22]/10 bg-white px-3.5 py-2"
                            >
                              <dt className="text-[10px] font-bold uppercase tracking-wide text-[#0B2E22]/55">
                                {formatFieldLabel(k)}
                              </dt>
                              <dd className="mt-0.5 break-words text-sm font-bold text-[#0B2E22]">
                                {v}
                              </dd>
                            </div>
                          ))}
                      </dl>
                    ) : !proof.pii_unlocked ? (
                      <div className="rounded-xl border border-[#0B2E22]/15 bg-[#FAF9F6] p-4 text-xs font-medium text-[#0B2E22]/75">
                        <div className="font-extrabold text-[#0B2E22]">
                          Citizen Privacy Lock Active — Zero PII Exposed
                        </div>
                        <p className="mt-1">
                          Public cryptographic proof verified without exposing personal fields. Present the citizen&apos;s QR holder token to unlock encrypted vault fields.
                        </p>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-[#0B2E22]/20 p-4 text-center text-xs text-[#0B2E22]/60">
                        {t("common.noData")}
                      </div>
                    )}
                  </div>

                  {/* Compact Print-Friendly Geo-Evidence Block (optional) */}
                  {proof.geo_evidence && (
                    <GeoEvidenceCard variant="print" evidence={proof.geo_evidence} />
                  )}

                  {/* Formal Government Signature & Office Seal Block */}
                  {proof.issuer_authority && (
                    <IssuerAuthorityCard
                      variant="print"
                      authority={proof.issuer_authority}
                      issuedAt={proof.entry.at}
                      keyIdOverride={proof.entry.kid}
                    />
                  )}

                  {/* Cryptographic Anchor & Phone-Scannable URL QR Block */}
                  <div className="flex flex-col items-center gap-4 rounded-2xl border border-[#0B2E22]/12 bg-[#0B2E22] p-4 text-white sm:flex-row sm:items-stretch">
                    <div className="flex shrink-0 flex-col items-center justify-center rounded-xl bg-white p-2">
                      <QRCodeSVG
                        value={verifyUrl}
                        size={118}
                        level="L"
                        includeMargin={true}
                        fgColor="#0B2E22"
                        bgColor="#FFFFFF"
                      />
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] font-bold text-[#E1FF04]">
                          {t("cert.qrCaption")}
                        </div>
                        <a
                          href={verifyUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="sakshi-no-print inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#14C8FF] hover:bg-white/20"
                        >
                          <ExternalLink className="h-2.5 w-2.5" />
                          /verify
                        </a>
                      </div>

                      <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-[10px]">
                        <div>
                          <div className="uppercase tracking-wider text-white/50">
                            {t("cert.leafIndexLabel")}
                          </div>
                          <div className="font-mono text-xs font-bold text-white">
                            #{proof.leaf_index} / {proof.checkpoint.size}
                          </div>
                        </div>

                        <div>
                          <div className="uppercase tracking-wider text-white/50">
                            {t("cert.keyIdLabel")}
                          </div>
                          <div className="truncate font-mono text-xs font-bold text-white">
                            {proof.checkpoint.key_id}
                          </div>
                        </div>

                        <div className="col-span-2">
                          <div className="uppercase tracking-wider text-white/50">
                            {t("cert.commitLabel")}
                          </div>
                          <div className="truncate font-mono text-[11px] font-bold text-[#14C8FF]">
                            {truncateHash(proof.entry.commit, 14, 12)}
                          </div>
                        </div>

                        <div className="col-span-2">
                          <div className="uppercase tracking-wider text-white/50">
                            {t("cert.merkleRootLabel")}
                          </div>
                          <div className="truncate font-mono text-[11px] font-bold text-[#E1FF04]">
                            {truncateHash(proof.checkpoint.root_hex, 14, 12)}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Honest Offline Trust Boundary Footnote */}
                  <footer className="border-t border-[#0B2E22]/10 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] font-bold text-[#0B2E22]/60">
                      <span>
                        {t("cert.originLabel")}: {proof.origin}
                      </span>
                      <span>
                        {proof.checkpoint.compact_bytes} B · Ed25519 · RFC 9162
                      </span>
                    </div>
                    <p className="mt-1.5 text-[10px] leading-relaxed text-[#0B2E22]/60">
                      {t("cert.footnote")}
                    </p>
                  </footer>
                </div>
              </article>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default PrintableCertificate;
