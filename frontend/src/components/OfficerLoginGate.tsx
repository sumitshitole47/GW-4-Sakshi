"use client";

import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from "lucide-react";
import {
  type DemoOfficerCard,
  type OfficerProfile,
  getDemoOfficers,
  getFriendlyErrorMessage,
  loginOfficer,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { MagneticButton } from "./motion/MagneticButton";
import { SpotlightBentoCard } from "./motion/SpotlightBentoCard";

export interface OfficerLoginGateProps {
  onAuthenticated: (officer: OfficerProfile) => void;
  expiredNotice?: boolean;
}

const DEPT_PILL_CLASSES: Record<string, string> = {
  "REV-LAND": "bg-[#0B2E22]/8 text-[#0B2E22] border-[#0B2E22]/15",
  "RTI-REPLY": "bg-[#E1FF04]/55 text-[#0B2E22] border-[#0B2E22]/15",
  "MUN-CERT": "bg-[#14C8FF]/15 text-[#0B2E22] border-[#14C8FF]/35",
  "TENDER-PWD": "bg-amber-100 text-amber-900 border-amber-300/70",
};

export function OfficerLoginGate({
  onAuthenticated,
  expiredNotice = false,
}: OfficerLoginGateProps) {
  const { t } = useI18n();

  const [officers, setOfficers] = useState<DemoOfficerCard[]>([]);
  const [loadingOfficers, setLoadingOfficers] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [officerId, setOfficerId] = useState("");
  const [passcode, setPasscode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [activeQuickId, setActiveQuickId] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getDemoOfficers()
      .then((res) => {
        if (!active) return;
        setOfficers(res.officers ?? []);
        setLoadError(null);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(getFriendlyErrorMessage(err));
      })
      .finally(() => {
        if (!active) return;
        setLoadingOfficers(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const idTrimmed = officerId.trim();
    if (!idTrimmed || !passcode) {
      setAuthError(t("auth.errMissingCreds"));
      return;
    }

    setSubmitting(true);
    try {
      const res = await loginOfficer(idTrimmed, passcode);
      onAuthenticated(res.officer);
    } catch (err) {
      setAuthError(getFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickLogin = async (card: DemoOfficerCard) => {
    setAuthError(null);
    setActiveQuickId(card.officer_id);
    try {
      const res = await loginOfficer(card.officer_id, card.demo_passcode);
      onAuthenticated(res.officer);
    } catch (err) {
      setAuthError(getFriendlyErrorMessage(err));
    } finally {
      setActiveQuickId(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-y-auto bg-[#F1F2EE] p-4 sm:p-6">
      <div className="mx-auto my-auto grid w-full max-w-[1140px] grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Deep Forest Simulated Parichay / DSC Sign-In Card */}
        <SpotlightBentoCard
          variant="dark"
          spotlightTone="lime"
          className="lg:col-span-5"
          contentClassName="flex flex-col justify-between p-6 sm:p-7"
        >
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#E1FF04]/30 bg-[#E1FF04]/12 px-3 py-1 font-mono text-[10px] font-extrabold uppercase tracking-wider text-[#E1FF04]">
              <Lock className="h-3 w-3" />
              {t("auth.badge")}
            </div>

            <h2 className="mt-4 font-display text-2xl font-extrabold tracking-tight text-white sm:text-[26px]">
              {t("auth.title")}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-white/72">
              {t("auth.subtitle")}
            </p>

            {expiredNotice && (
              <div className="mt-4 flex items-start gap-2 rounded-2xl border border-amber-300/40 bg-amber-500/15 px-3.5 py-2.5 text-xs font-semibold text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <span>{t("auth.sessionExpired")}</span>
              </div>
            )}

            <form onSubmit={handleManualSubmit} className="mt-6 space-y-3.5">
              <div>
                <label
                  htmlFor="sakshi-officer-id"
                  className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-white/70"
                >
                  {t("auth.officerIdLabel")}
                </label>
                <input
                  id="sakshi-officer-id"
                  type="text"
                  autoComplete="username"
                  value={officerId}
                  onChange={(e) => setOfficerId(e.target.value)}
                  placeholder="MH-REV-01"
                  className="w-full rounded-2xl border border-white/15 bg-[#071F17] px-4 py-2.5 font-mono text-sm font-semibold text-white placeholder:text-white/30 focus:border-[#E1FF04] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="sakshi-officer-passcode"
                  className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-white/70"
                >
                  {t("auth.passcodeLabel")}
                </label>
                <input
                  id="sakshi-officer-passcode"
                  type="password"
                  autoComplete="current-password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full rounded-2xl border border-white/15 bg-[#071F17] px-4 py-2.5 font-mono text-sm font-semibold text-white placeholder:text-white/30 focus:border-[#E1FF04] focus:outline-none"
                />
              </div>

              {authError && (
                <div
                  role="alert"
                  className="rounded-2xl border border-[#FF3B30]/50 bg-[#FF3B30]/18 px-3.5 py-2.5 text-xs font-bold text-[#FFD1CE]"
                >
                  {authError}
                </div>
              )}

              <div className="pt-1">
                <MagneticButton
                  type="submit"
                  variant="lime"
                  size="md"
                  className="w-full"
                  hideIcon
                  disabled={submitting || activeQuickId !== null}
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-4 w-4" />
                  )}
                  {submitting ? t("auth.signingIn") : t("auth.signInBtn")}
                </MagneticButton>
              </div>
            </form>
          </div>

          <div className="mt-6 rounded-2xl border border-white/12 bg-white/5 px-4 py-3 text-[11px] leading-relaxed text-white/75">
            <span className="font-bold text-[#14C8FF]">{t("auth.honestNoteLabel")} </span>
            {t("auth.honestNote")}
          </div>
        </SpotlightBentoCard>

        {/* Right: Elevated White 1-Click Judge Demo Access Card */}
        <SpotlightBentoCard
          variant="light"
          spotlightTone="cyan"
          className="lg:col-span-7"
          contentClassName="flex flex-col p-6 sm:p-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#0B2E22]/8 pb-4">
            <div>
              <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-extrabold uppercase tracking-wider text-[#0B2E22]/60">
                <Sparkles className="h-3.5 w-3.5 text-[#0B2E22]" />
                {t("auth.quickEyebrow")}
              </div>
              <h3 className="mt-1 font-display text-lg font-extrabold text-[#0B2E22]">
                {t("auth.quickTitle")}
              </h3>
            </div>
            <span className="rounded-full bg-[#E1FF04] px-3 py-1 font-mono text-[10px] font-extrabold text-[#0B2E22]">
              {t("auth.syntheticBadge")}
            </span>
          </div>

          <p className="mt-3 text-xs text-[#0B2E22]/65">{t("auth.quickSubtitle")}</p>

          <div className="mt-4 flex-1 space-y-2.5">
            {loadingOfficers ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs font-medium text-[#0B2E22]/55">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("common.loading")}
              </div>
            ) : loadError ? (
              <div className="rounded-2xl border border-[#FF3B30]/30 bg-[#FFF5F5] p-4 text-xs font-semibold text-[#B42318]">
                {loadError}
              </div>
            ) : (
              officers.map((card) => {
                const isAdmin = card.role === "CHIEF_ADMIN";
                const isLoadingThis = activeQuickId === card.officer_id;
                const deptBadge = isAdmin
                  ? t("auth.allDeptsBadge")
                  : card.allowed_depts[0] ?? "";

                return (
                  <motion.button
                    key={card.officer_id}
                    type="button"
                    whileHover={{ x: 2 }}
                    whileTap={{ scale: 0.99 }}
                    disabled={submitting || activeQuickId !== null}
                    onClick={() => void handleQuickLogin(card)}
                    className={`group flex w-full cursor-pointer flex-wrap items-center justify-between gap-3 rounded-[22px] border p-3.5 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                      isAdmin
                        ? "border-[#0B2E22] bg-[#0B2E22] text-white hover:bg-[#144333]"
                        : "border-[#0B2E22]/10 bg-[#FAF9F6] text-[#0B2E22] hover:border-[#0B2E22]/35 hover:bg-white hover:shadow-sm"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <UserCheck
                          className={`h-4 w-4 shrink-0 ${
                            isAdmin ? "text-[#E1FF04]" : "text-[#0B2E22]"
                          }`}
                        />
                        <span className="text-sm font-extrabold">{card.name}</span>
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-extrabold ${
                            isAdmin
                              ? "border-[#E1FF04]/40 bg-[#E1FF04] text-[#0B2E22]"
                              : DEPT_PILL_CLASSES[deptBadge] ??
                                "border-[#0B2E22]/15 bg-white text-[#0B2E22]"
                          }`}
                        >
                          {deptBadge}
                        </span>
                      </div>
                      <p
                        className={`mt-1 text-xs font-medium ${
                          isAdmin ? "text-white/75" : "text-[#0B2E22]/62"
                        }`}
                      >
                        {card.title}
                      </p>
                      <div
                        className={`mt-1.5 flex flex-wrap items-center gap-3 font-mono text-[10.5px] ${
                          isAdmin ? "text-[#14C8FF]" : "text-[#0B2E22]/55"
                        }`}
                      >
                        <span>ID: {card.officer_id}</span>
                        <span className="inline-flex items-center gap-1">
                          <KeyRound className="h-3 w-3" />
                          {card.bound_key_id}
                        </span>
                      </div>
                    </div>

                    <div
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-extrabold transition ${
                        isAdmin
                          ? "bg-[#E1FF04] text-[#0B2E22]"
                          : "bg-[#0B2E22] text-[#E1FF04] group-hover:bg-[#144333]"
                      }`}
                    >
                      {isLoadingThis ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <>
                          {t("auth.quickEnter")}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </>
                      )}
                    </div>
                  </motion.button>
                );
              })
            )}
          </div>
        </SpotlightBentoCard>
      </div>
    </div>
  );
}

export default OfficerLoginGate;
