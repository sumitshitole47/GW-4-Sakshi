"use client";

import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  CalendarClock,
  CheckCircle2,
  FileEdit,
  Gauge,
  GitBranch,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Split,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  OFFICER_SESSION_CLEARED_EVENT,
  getFriendlyErrorMessage,
  getStoredOfficerSession,
  loginOfficer,
  logoutOfficer,
  restoreRedTeamState,
  runBenchmark,
  runRedTeamAttack,
  runRedTeamFuzz,
  type AttackType,
  type BenchmarkResponse,
  type FuzzResponse,
  type OfficerProfile,
  type RedTeamAttackResponse,
} from "@/lib/api";
import { useI18n, type Locale } from "@/lib/i18n";
import { MerkleTreeViz } from "@/components/MerkleTreeViz";
import { MagneticButton } from "@/components/motion/MagneticButton";

export interface RedTeamLabProps {
  onDataChanged?: () => void;
}

type LabTab = "hacks" | "fuzz" | "bench";

interface LocalCopy {
  tabHacks: string;
  tabFuzz: string;
  tabBench: string;
  pickAttack: string;
  restoreCleanDb: string;
  normalPortal: string;
  sakshiLabel: string;
  fooled: string;
  caught: string;
  whyCaught: string;
  viewBrokenTree: string;
  hideBrokenTree: string;
  emptyAttackTitle: string;
  emptyAttackDesc: string;
  attackLabels: Record<AttackType, string>;
  fuzzBtn: string;
  fuzzRunning: string;
  fuzzSubtitle: string;
  fuzzClassGrid: string;
  sakshiScore: string;
  normalScore: string;
  zeroFalseAlarms: string;
  falseAlarmsCount: string;
  benchBtn: string;
  benchRunning: string;
  benchSubtitle: string;
  kpiAvg: string;
  kpiMax: string;
  kpiProof: string;
  kpiQr: string;
  targetBarTitle: string;
  targetLabel: string;
  actualMaxLabel: string;
  buildNote: string;
  restoredOk: string;
}

const LOCAL_COPY: Record<Locale, LocalCopy> = {
  en: {
    tabHacks: "Try Insider Hacks",
    tabFuzz: "Auto Attack Tester",
    tabBench: "1 Lakh Record Speed Test",
    pickAttack: "Pick an Attack",
    restoreCleanDb: "Restore Clean DB",
    normalPortal: "Normal Govt Portal",
    sakshiLabel: "Sakshi Independent Monitor",
    fooled: "FOOLED",
    caught: "CAUGHT",
    whyCaught: "What happened & how Sakshi caught it",
    viewBrokenTree: "View Broken Red Tree",
    hideBrokenTree: "Hide Broken Red Tree",
    emptyAttackTitle: "Click any attack on the left",
    emptyAttackDesc:
      "Every button runs a real live attack against the backend SQLite database and compares a normal portal check against Sakshi's Merkle Watchdog.",
    attackLabels: {
      backdate_entry: "Backdate RTI",
      modify_content: "Swap 7/12 Content",
      delete_record: "Delete Record",
      reorder_records: "Reorder History",
      post_revocation_forgery: "Revoked Key Forgery",
      split_view_fork: "Split-View Server",
    },
    fuzzBtn: "Run Live Attack Fuzzer (100 Trials)",
    fuzzRunning: "Running 100 attack trials…",
    fuzzSubtitle:
      "Executes 16 distinct attack classes live in memory (no DB mutation) plus 40 honest runs to measure detection rate and false alarms.",
    fuzzClassGrid: "All 16 Attack Classes (detected / total)",
    sakshiScore: "Sakshi Caught",
    normalScore: "Normal Portal Caught",
    zeroFalseAlarms: "0 False Alarms",
    falseAlarmsCount: "{n} False Alarms",
    benchBtn: "Run Live 1,00,000-Record Benchmark",
    benchRunning: "Building 1,00,000-record Merkle log…",
    benchSubtitle:
      "Constructs a real 1 lakh entry RFC 9162 log, signs a checkpoint, and verifies 500 random citizen proofs against the 2,000 ms GW-4 target.",
    kpiAvg: "Avg Verify Time",
    kpiMax: "Max Verify Time",
    kpiProof: "Proof Size",
    kpiQr: "Checkpoint QR",
    targetBarTitle: "Worst-Case Verification Time vs 2,000 ms GW-4 Target",
    targetLabel: "2,000 ms Target",
    actualMaxLabel: "Sakshi Max",
    buildNote:
      "Built 1,00,000 records in {build}s · Signed checkpoint in {sign} ms · Consistency check in {cons} ms",
    restoredOk: "Clean database restored across Maharashtra and Karnataka logs.",
  },
  hi: {
    tabHacks: "इनसाइडर हैक आज़माएँ",
    tabFuzz: "ऑटो अटैक टेस्टर",
    tabBench: "1 लाख रिकॉर्ड स्पीड टेस्ट",
    pickAttack: "हमला चुनें",
    restoreCleanDb: "स्वच्छ DB बहाल करें",
    normalPortal: "सामान्य सरकारी पोर्टल",
    sakshiLabel: "साक्षी स्वतंत्र मॉनिटर",
    fooled: "धोखा खा गया",
    caught: "पकड़ा गया",
    whyCaught: "क्या हुआ और साक्षी ने कैसे पकड़ा",
    viewBrokenTree: "टूटा लाल ट्री देखें",
    hideBrokenTree: "टूटा लाल ट्री छिपाएँ",
    emptyAttackTitle: "बाईं ओर किसी भी हमले पर क्लिक करें",
    emptyAttackDesc:
      "हर बटन बैकएंड SQLite डेटाबेस पर लाइव हमला चलाता है और सामान्य पोर्टल की तुलना साक्षी के मर्कल वॉचडॉग से करता है।",
    attackLabels: {
      backdate_entry: "RTI बैकडेट करें",
      modify_content: "7/12 सामग्री बदलें",
      delete_record: "रिकॉर्ड हटाएँ",
      reorder_records: "इतिहास क्रम बदलें",
      post_revocation_forgery: "रद्द कुंजी से जालसाजी",
      split_view_fork: "स्प्लिट-व्यू सर्वर",
    },
    fuzzBtn: "लाइव अटैक फ़ज़र चलाएँ (100 ट्रायल)",
    fuzzRunning: "100 हमले चल रहे हैं…",
    fuzzSubtitle:
      "इन-मेमोरी (बिना DB बदलाव) 16 अलग हमले और 40 ईमानदार रन चलाकर पहचान दर और गलत अलार्म की जाँच करता है।",
    fuzzClassGrid: "सभी 16 हमले की श्रेणियाँ (पकड़े / कुल)",
    sakshiScore: "साक्षी ने पकड़ा",
    normalScore: "सामान्य पोर्टल ने पकड़ा",
    zeroFalseAlarms: "0 गलत अलार्म",
    falseAlarmsCount: "{n} गलत अलार्म",
    benchBtn: "लाइव 1,00,000-रिकॉर्ड बेंचमार्क चलाएँ",
    benchRunning: "1,00,000 रिकॉर्ड मर्कल लॉग बन रहा है…",
    benchSubtitle:
      "असली 1 लाख प्रविष्टियों का RFC 9162 लॉग बनाकर 500 नागरिक प्रूफ़ को 2,000 ms लक्ष्य के विरुद्ध मापता है।",
    kpiAvg: "औसत सत्यापन समय",
    kpiMax: "अधिकतम सत्यापन समय",
    kpiProof: "प्रूफ़ आकार",
    kpiQr: "चेकपॉइंट QR",
    targetBarTitle: "अधिकतम सत्यापन समय बनाम 2,000 ms GW-4 लक्ष्य",
    targetLabel: "2,000 ms लक्ष्य",
    actualMaxLabel: "साक्षी अधिकतम",
    buildNote:
      "1,00,000 रिकॉर्ड {build}s में बने · चेकपॉइंट साइन {sign} ms · कंसिस्टेंसी जाँच {cons} ms",
    restoredOk: "महाराष्ट्र और कर्नाटक लॉग का स्वच्छ डेटाबेस बहाल हुआ।",
  },
  mr: {
    tabHacks: "इनसाइडर हॅक करून पहा",
    tabFuzz: "ऑटो अटॅक टेस्टर",
    tabBench: "1 लाख नोंद स्पीड टेस्ट",
    pickAttack: "हल्ला निवडा",
    restoreCleanDb: "स्वच्छ DB पुनर्संचयित करा",
    normalPortal: "सामान्य सरकारी पोर्टल",
    sakshiLabel: "साक्षी स्वतंत्र मॉनिटर",
    fooled: "फसले",
    caught: "पकडले",
    whyCaught: "काय घडले आणि साक्षीने कसे पकडले",
    viewBrokenTree: "तुटलेला लाल ट्री पहा",
    hideBrokenTree: "तुटलेला लाल ट्री लपवा",
    emptyAttackTitle: "डावीकडील कोणत्याही हल्ल्यावर क्लिक करा",
    emptyAttackDesc:
      "प्रत्येक बटण बॅकएंड SQLite डेटाबेसवर थेट हल्ला करते आणि सामान्य पोर्टलची तुलना साक्षीच्या मर्कल वॉचडॉगशी करते.",
    attackLabels: {
      backdate_entry: "RTI बॅकडेट करा",
      modify_content: "7/12 मजकूर बदला",
      delete_record: "नोंद हटवा",
      reorder_records: "इतिहास क्रम बदला",
      post_revocation_forgery: "रद्द कीने बनावटगिरी",
      split_view_fork: "स्प्लिट-व्ह्यू सर्व्हर",
    },
    fuzzBtn: "लाइव्ह अटॅक फझर चालवा (100 ट्रायल्स)",
    fuzzRunning: "100 हल्ले चालू आहेत…",
    fuzzSubtitle:
      "इन-मेमरी (DB न बदलता) 16 वेगवेगळे हल्ले आणि 40 प्रामाणिक रन चालवून ओळख दर आणि चुकीचे अलार्म मोजते.",
    fuzzClassGrid: "सर्व 16 हल्ला वर्ग (पकडले / एकूण)",
    sakshiScore: "साक्षीने पकडले",
    normalScore: "सामान्य पोर्टलने पकडले",
    zeroFalseAlarms: "0 चुकीचे अलार्म",
    falseAlarmsCount: "{n} चुकीचे अलार्म",
    benchBtn: "लाइव्ह 1,00,000-नोंद बेंचमार्क चालवा",
    benchRunning: "1,00,000 नोंदींचा मर्कल लॉग तयार होत आहे…",
    benchSubtitle:
      "खरा 1 लाख नोंदींचा RFC 9162 लॉग तयार करून 500 नागरिक पुराव्यांची 2,000 ms लक्ष्याशी तुलना करते.",
    kpiAvg: "सरासरी पडताळणी वेळ",
    kpiMax: "कमाल पडताळणी वेळ",
    kpiProof: "पुरावा आकार",
    kpiQr: "चेकपॉइंट QR",
    targetBarTitle: "कमाल पडताळणी वेळ विरुद्ध 2,000 ms GW-4 लक्ष्य",
    targetLabel: "2,000 ms लक्ष्य",
    actualMaxLabel: "साक्षी कमाल",
    buildNote:
      "1,00,000 नोंदी {build}s मध्ये तयार · चेकपॉइंट स्वाक्षरी {sign} ms · सुसंगतता तपासणी {cons} ms",
    restoredOk: "महाराष्ट्र आणि कर्नाटक लॉगचा स्वच्छ डेटाबेस पुनर्संचयित झाला.",
  },
};

const ATTACK_LIST: Array<{
  type: AttackType;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { type: "backdate_entry", icon: CalendarClock },
  { type: "modify_content", icon: FileEdit },
  { type: "delete_record", icon: Trash2 },
  { type: "reorder_records", icon: ArrowLeftRight },
  { type: "post_revocation_forgery", icon: KeyRound },
  { type: "split_view_fork", icon: Split },
];

export function RedTeamLab({ onDataChanged }: RedTeamLabProps) {
  const { t, locale } = useI18n();
  const copy = LOCAL_COPY[locale];

  const [tab, setTab] = useState<LabTab>("hacks");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Inline Chief Admin auth state (needed only for DB-mutating attacks & restore)
  const [officer, setOfficer] = useState<OfficerProfile | null>(null);
  const [adminId, setAdminId] = useState("MH-ADMIN-01");
  const [adminPasscode, setAdminPasscode] = useState("");
  const [adminAuthBusy, setAdminAuthBusy] = useState(false);
  const [adminAuthError, setAdminAuthError] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => {
      const s = getStoredOfficerSession();
      setOfficer(s?.officer ?? null);
    };
    sync();
    window.addEventListener(OFFICER_SESSION_CLEARED_EVENT, sync);
    return () => window.removeEventListener(OFFICER_SESSION_CLEARED_EVENT, sync);
  }, []);

  const isChiefAdmin = officer?.role === "CHIEF_ADMIN";

  const handleAdminSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminId.trim() || !adminPasscode) return;
    setAdminAuthBusy(true);
    setAdminAuthError(null);
    setError(null);
    try {
      const res = await loginOfficer(adminId.trim(), adminPasscode);
      setOfficer(res.officer);
      setAdminPasscode("");
      if (res.officer.role !== "CHIEF_ADMIN") {
        setAdminAuthError(
          `Signed in as ${res.officer.officer_id} (${res.officer.role}). Live DB attacks require CHIEF_ADMIN (MH-ADMIN-01).`
        );
      }
    } catch (err) {
      setAdminAuthError(getFriendlyErrorMessage(err));
    } finally {
      setAdminAuthBusy(false);
    }
  };

  const handleAdminSignOut = () => {
    logoutOfficer(true);
    setOfficer(null);
  };

  // Tab 1: Insider Hacks
  const [runningAttack, setRunningAttack] = useState<AttackType | "restore" | null>(null);
  const [attackResult, setAttackResult] = useState<RedTeamAttackResponse | null>(null);
  const [showTree, setShowTree] = useState(false);

  // Tab 2: Fuzzer
  const [fuzzLoading, setFuzzLoading] = useState(false);
  const [fuzzResult, setFuzzResult] = useState<FuzzResponse | null>(null);

  // Tab 3: Benchmark
  const [benchLoading, setBenchLoading] = useState(false);
  const [benchResult, setBenchResult] = useState<BenchmarkResponse | null>(null);

  const handleRunAttack = async (attackType: AttackType) => {
    const needsAdmin = attackType !== "split_view_fork";
    if (needsAdmin && !isChiefAdmin) {
      setError("Chief Admin sign-in (MH-ADMIN-01) is required for live DB-mutating attacks. Split-View Server, Auto Attack Tester, and Speed Test remain open to all judges.");
      return;
    }
    setRunningAttack(attackType);
    setError(null);
    setNotice(null);
    try {
      const res = await runRedTeamAttack(attackType);
      setAttackResult(res);
      setShowTree(false);
      onDataChanged?.();
    } catch (err) {
      setError(getFriendlyErrorMessage(err));
    } finally {
      setRunningAttack(null);
    }
  };

  const handleRestore = async () => {
    if (!isChiefAdmin) {
      setError("Chief Admin sign-in (MH-ADMIN-01) is required to restore the live database.");
      return;
    }
    setRunningAttack("restore");
    setError(null);
    setNotice(null);
    try {
      await restoreRedTeamState();
      setAttackResult(null);
      setShowTree(false);
      setNotice(copy.restoredOk);
      onDataChanged?.();
    } catch (err) {
      setError(getFriendlyErrorMessage(err));
    } finally {
      setRunningAttack(null);
    }
  };

  const handleRunFuzz = async () => {
    setFuzzLoading(true);
    setError(null);
    try {
      const res = await runRedTeamFuzz(100, 40);
      setFuzzResult(res);
    } catch (err) {
      setError(getFriendlyErrorMessage(err));
    } finally {
      setFuzzLoading(false);
    }
  };

  const handleRunBenchmark = async () => {
    setBenchLoading(true);
    setError(null);
    try {
      const res = await runBenchmark(100000, 500);
      setBenchResult(res);
    } catch (err) {
      setError(getFriendlyErrorMessage(err));
    } finally {
      setBenchLoading(false);
    }
  };

  const sakshiPct = fuzzResult
    ? Math.round((100 * fuzzResult.attack_detected) / Math.max(1, fuzzResult.attack_trials))
    : 0;

  const naiveDetected = Boolean(attackResult?.naive_verdict?.detected);
  const sakshiDetected = Boolean(attackResult?.sakshi_verdict?.detected);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#F1F2EE]">
      {/* Top Bar with Framer Motion Sliding Pill Switcher */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#0B2E22]/8 bg-white px-5 py-3.5">
        <div className="min-w-0">
          <h1 className="truncate font-display text-base font-extrabold tracking-tight text-[#0B2E22]">
            {t("redteam.title")}
          </h1>
        </div>

        <div className="inline-flex items-center rounded-full border border-[#0B2E22]/10 bg-[#F1F2EE] p-1">
          {(
            [
              { id: "hacks", label: copy.tabHacks, icon: ShieldAlert },
              { id: "fuzz", label: copy.tabFuzz, icon: Activity },
              { id: "bench", label: copy.tabBench, icon: Gauge },
            ] as Array<{
              id: LabTab;
              label: string;
              icon: React.ComponentType<{ className?: string }>;
            }>
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                  active
                    ? "text-[#E1FF04]"
                    : "text-[#0B2E22]/70 hover:text-[#0B2E22]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="redteamSubTab"
                    transition={{ type: "spring", stiffness: 430, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-[#0B2E22] shadow-sm"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Inline Feedback */}
      {error && (
        <div className="mx-5 mt-4 flex shrink-0 items-center gap-2 rounded-2xl border border-[#FF3B30]/35 bg-[#FFF5F5] px-4 py-2.5 text-xs font-bold text-[#B42318]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#FF3B30]" />
          <span>{error}</span>
        </div>
      )}
      {notice && !error && (
        <div className="mx-5 mt-4 flex shrink-0 items-center gap-2 rounded-full border border-[#E1FF04]/60 bg-[#0B2E22] px-4 py-2.5 text-xs font-extrabold text-[#E1FF04]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* TAB 1: Insider Hacks */}
      {tab === "hacks" && (
        <div className="flex flex-1 flex-col gap-3 overflow-hidden p-4">
          {/* Inline Chief Admin Mini-Login Bar */}
          {!isChiefAdmin ? (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#0B2E22]/12 bg-white px-4 py-2.5 shadow-xs">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0B2E22] text-[#E1FF04]">
                  <Lock className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[#0B2E22]">
                    Chief Admin Sign-In Required for Live DB Attacks
                  </p>
                  <p className="text-[11px] text-[#0B2E22]/60">
                    Split-View Server, Auto Attack Tester, and 1 Lakh Speed Test remain open to all judges without login.
                  </p>
                </div>
              </div>

              <form onSubmit={(e) => void handleAdminSignIn(e)} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={adminId}
                  onChange={(e) => setAdminId(e.target.value)}
                  placeholder="MH-ADMIN-01"
                  aria-label="Chief Admin Officer ID"
                  className="w-32 rounded-full border border-[#0B2E22]/15 bg-[#FAF9F6] px-3 py-1.5 font-mono text-[11px] font-bold text-[#0B2E22] focus:border-[#0B2E22] focus:bg-white focus:outline-none"
                />
                <input
                  type="password"
                  value={adminPasscode}
                  onChange={(e) => setAdminPasscode(e.target.value)}
                  placeholder="Admin passcode"
                  aria-label="Chief Admin Passcode"
                  className="w-36 rounded-full border border-[#0B2E22]/15 bg-[#FAF9F6] px-3 py-1.5 text-[11px] font-semibold text-[#0B2E22] focus:border-[#0B2E22] focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={adminAuthBusy || !adminId.trim() || !adminPasscode}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#0B2E22] px-3.5 py-1.5 text-[11px] font-extrabold text-[#E1FF04] transition hover:bg-[#144333] disabled:opacity-50"
                >
                  {adminAuthBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <KeyRound className="h-3 w-3" />}
                  Unlock DB Lab
                </button>
              </form>
              {adminAuthError && (
                <p className="w-full text-[11px] font-bold text-[#B42318]">
                  {adminAuthError}
                </p>
              )}
            </div>
          ) : (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-300/70 bg-[#0B2E22] px-4 py-2 text-xs text-white">
              <div className="flex items-center gap-2 font-bold">
                <ShieldCheck className="h-4 w-4 text-[#E1FF04]" />
                <span>
                  Chief Admin Unlocked ({officer?.officer_id}) — Live DB mutations & restore enabled
                </span>
              </div>
              <button
                type="button"
                onClick={handleAdminSignOut}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white/12 px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-[#E1FF04] hover:text-[#0B2E22]"
              >
                <LogOut className="h-3 w-3" />
                Sign out
              </button>
            </div>
          )}

          <div className="flex min-h-0 flex-1 gap-4 overflow-hidden">
          {/* Left Attack Rail */}
          <aside className="flex w-[272px] shrink-0 flex-col overflow-hidden rounded-[28px] border border-[#0B2E22]/10 bg-white p-4 shadow-[0_18px_40px_-26px_rgba(11,46,34,0.18)]">
            <h2 className="mb-3 font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-[#0B2E22]/55">
              {copy.pickAttack}
            </h2>
            <div className="flex flex-1 flex-col gap-2 overflow-y-auto pr-0.5">
              {ATTACK_LIST.map(({ type, icon: Icon }) => {
                const isActive = attackResult?.attack_type === type;
                const isBusy = runningAttack === type;
                const isReadOnly = type === "split_view_fork";
                const locked = !isReadOnly && !isChiefAdmin;
                return (
                  <motion.button
                    key={type}
                    type="button"
                    whileHover={{ x: 2 }}
                    whileTap={{ scale: 0.985 }}
                    onClick={() => void handleRunAttack(type)}
                    disabled={runningAttack !== null}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-2xl border px-3.5 py-3 text-left text-xs font-bold transition disabled:opacity-50 ${
                      isActive
                        ? "border-[#FF3B30] bg-[#FF3B30] text-white shadow-[0_12px_26px_-14px_rgba(255,59,48,0.65)]"
                        : locked
                          ? "border-[#0B2E22]/10 bg-[#FAF9F6] text-[#0B2E22]/55 hover:border-[#0B2E22]/25"
                          : "border-[#0B2E22]/10 bg-[#FAF9F6] text-[#0B2E22] hover:border-[#FF3B30]/45 hover:bg-[#FFF5F5]"
                    }`}
                  >
                    {isBusy ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                    ) : (
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive
                            ? "text-white"
                            : locked
                              ? "text-[#0B2E22]/40"
                              : "text-[#FF3B30]"
                        }`}
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate">{copy.attackLabels[type]}</span>
                    {isReadOnly ? (
                      <span className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[9px] font-extrabold ${isActive ? "bg-white/20 text-white" : "bg-[#E1FF04] text-[#0B2E22]"}`}>
                        OPEN
                      </span>
                    ) : locked ? (
                      <Lock className="h-3.5 w-3.5 shrink-0 text-[#0B2E22]/35" />
                    ) : null}
                  </motion.button>
                );
              })}
            </div>

            <div className="mt-3 border-t border-[#0B2E22]/8 pt-3">
              <MagneticButton
                variant="lime"
                size="sm"
                hideIcon
                className="w-full"
                disabled={runningAttack !== null || !isChiefAdmin}
                onClick={() => void handleRestore()}
              >
                {runningAttack === "restore" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                {copy.restoreCleanDb}
              </MagneticButton>
            </div>
          </aside>

          {/* Right Verdict Stage */}
          <div className="flex-1 overflow-y-auto pr-1">
            <AnimatePresence mode="wait">
              {!attackResult ? (
                <motion.div
                  key="empty-hack"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="flex h-full flex-col items-center justify-center rounded-[28px] border border-dashed border-[#0B2E22]/20 bg-white px-6 text-center"
                >
                  <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-3xl bg-[#0B2E22] text-[#FF3B30] shadow-lg">
                    <ShieldAlert className="h-8 w-8" />
                  </div>
                  <h3 className="font-display text-lg font-extrabold text-[#0B2E22]">
                    {copy.emptyAttackTitle}
                  </h3>
                  <p className="mt-1.5 max-w-md text-sm leading-relaxed text-[#0B2E22]/65">
                    {copy.emptyAttackDesc}
                  </p>
                </motion.div>
              ) : (
                <motion.div
                  key={attackResult.attack_type}
                  initial={{ opacity: 0, y: 12, scale: 0.99 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ type: "spring", stiffness: 320, damping: 26 }}
                  className="mx-auto max-w-3xl space-y-4 pb-4"
                >
                  {/* Attack Header */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[28px] border border-[#0B2E22]/10 bg-white p-5 shadow-[0_14px_34px_-24px_rgba(11,46,34,0.16)]">
                    <div>
                      <span className="rounded-full bg-[#FF3B30]/12 px-2.5 py-0.5 font-mono text-[10px] font-extrabold text-[#FF3B30]">
                        {attackResult.attack_type}
                      </span>
                      <h2 className="mt-1 font-display text-xl font-extrabold text-[#0B2E22]">
                        {copy.attackLabels[attackResult.attack_type]}
                      </h2>
                    </div>

                    {attackResult.tamper_trace && (
                      <button
                        type="button"
                        onClick={() => setShowTree((prev) => !prev)}
                        className={`inline-flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-xs font-extrabold transition ${
                          showTree
                            ? "bg-[#FF3B30] text-white"
                            : "border border-[#FF3B30]/40 bg-[#FFF5F5] text-[#FF3B30] hover:bg-[#FF3B30] hover:text-white"
                        }`}
                      >
                        <GitBranch className="h-3.5 w-3.5" />
                        {showTree ? copy.hideBrokenTree : copy.viewBrokenTree}
                      </button>
                    )}
                  </div>

                  {/* Side-by-Side Comparison Cards */}
                  <div className="grid gap-4 sm:grid-cols-2">
                    {/* Muted White: Normal Govt Portal */}
                    <motion.div
                      initial={{ opacity: 0, x: -12 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ type: "spring", stiffness: 280, damping: 24 }}
                      className="rounded-[28px] border border-[#0B2E22]/12 bg-white p-6 shadow-[0_14px_34px_-24px_rgba(11,46,34,0.16)]"
                    >
                      <p className="font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-[#0B2E22]/55">
                        {copy.normalPortal}
                      </p>
                      <div className="mt-3 flex items-center gap-3">
                        {naiveDetected ? (
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
                            <AlertTriangle className="h-6 w-6" />
                          </span>
                        ) : (
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FF3B30]/12 text-[#FF3B30]">
                            <XCircle className="h-6 w-6" />
                          </span>
                        )}
                        <span
                          className={`font-display text-3xl font-extrabold tracking-tight ${
                            naiveDetected ? "text-amber-700" : "text-[#FF3B30]"
                          }`}
                        >
                          {naiveDetected ? copy.caught : copy.fooled}
                        </span>
                      </div>
                      <p className="mt-3 text-xs leading-relaxed text-[#0B2E22]/70">
                        {attackResult.naive_verdict?.explanation ??
                          String(attackResult.naive_verdict?.verdict ?? "")}
                      </p>
                    </motion.div>

                    {/* Deep Forest + Acid Lime: Sakshi */}
                    <motion.div
                      initial={{ opacity: 0, x: 12 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ type: "spring", stiffness: 280, damping: 24 }}
                      className="sakshi-dot-grid-dark relative overflow-hidden rounded-[28px] border border-[#E1FF04]/40 bg-[#0B2E22] p-6 text-white shadow-[0_24px_54px_-24px_rgba(11,46,34,0.6)]"
                    >
                      <p className="font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-[#14C8FF]">
                        {copy.sakshiLabel}
                      </p>
                      <div className="mt-3 flex items-center gap-3">
                        {sakshiDetected ? (
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E1FF04] text-[#0B2E22]">
                            <ShieldCheck className="h-6 w-6" />
                          </span>
                        ) : (
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FF3B30] text-white">
                            <XCircle className="h-6 w-6" />
                          </span>
                        )}
                        <span
                          className={`font-display text-3xl font-extrabold tracking-tight ${
                            sakshiDetected ? "text-[#E1FF04]" : "text-[#FF6B63]"
                          }`}
                        >
                          {sakshiDetected ? copy.caught : copy.fooled}
                        </span>
                      </div>
                      <p className="mt-3 font-mono text-xs font-bold text-white/90">
                        {attackResult.sakshi_verdict?.alert ?? ""}
                      </p>
                    </motion.div>
                  </div>

                  {/* Plain Explanation */}
                  <div className="rounded-[28px] border border-[#0B2E22]/10 bg-white p-5 shadow-[0_14px_34px_-24px_rgba(11,46,34,0.16)]">
                    <h3 className="font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-[#0B2E22]/55">
                      {copy.whyCaught}
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-[#0B2E22]">
                      {attackResult.description}
                    </p>
                    {attackResult.sakshi_verdict?.explanation && (
                      <p className="mt-3 rounded-2xl bg-[#0B2E22] px-4 py-3 text-xs font-semibold text-[#E1FF04]">
                        {attackResult.sakshi_verdict.explanation}
                      </p>
                    )}
                  </div>

                  {/* Collapsible Broken Red Tree */}
                  {showTree && attackResult.tamper_trace && (
                    <MerkleTreeViz
                      trace={attackResult.tamper_trace}
                      mode="tamper"
                      title={copy.viewBrokenTree}
                      subtitle={attackResult.sakshi_verdict?.alert ?? undefined}
                      expectedRootHex={attackResult.tamper_trace.expected_root_hex}
                      foundRootHex={attackResult.tamper_trace.db_root_hex}
                    />
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          </div>
        </div>
      )}

      {/* TAB 2: Auto Attack Tester (Fuzzer) */}
      {tab === "fuzz" && (
        <div className="flex-1 overflow-y-auto p-5">
          <div className="mx-auto max-w-4xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-[28px] border border-[#0B2E22]/10 bg-white p-6 shadow-[0_18px_40px_-26px_rgba(11,46,34,0.18)]">
              <div className="max-w-xl">
                <h2 className="font-display text-base font-extrabold text-[#0B2E22]">
                  {t("redteam.fuzzTitle")}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#0B2E22]/65">
                  {copy.fuzzSubtitle}
                </p>
              </div>
              <MagneticButton
                variant="dark"
                size="md"
                hideIcon
                disabled={fuzzLoading}
                onClick={() => void handleRunFuzz()}
              >
                {fuzzLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#E1FF04]" />
                ) : (
                  <Activity className="h-4 w-4 text-[#E1FF04]" />
                )}
                {fuzzLoading ? copy.fuzzRunning : copy.fuzzBtn}
              </MagneticButton>
            </div>

            {fuzzResult && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sakshi-dot-grid-dark rounded-[28px] border border-[#E1FF04]/40 bg-[#0B2E22] p-6 text-white shadow-[0_22px_50px_-24px_rgba(11,46,34,0.6)]">
                    <p className="font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-[#14C8FF]">
                      {copy.sakshiScore}
                    </p>
                    <p className="mt-1.5 font-display text-5xl font-extrabold text-[#E1FF04]">
                      {sakshiPct}%
                    </p>
                    <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-white/12">
                      <motion.div
                        initial={{ width: "0%" }}
                        animate={{ width: `${sakshiPct}%` }}
                        transition={{ type: "spring", stiffness: 120, damping: 20 }}
                        className="h-full rounded-full bg-[#E1FF04]"
                      />
                    </div>
                    <p className="mt-2.5 text-xs font-semibold text-white/80">
                      {fuzzResult.attack_detected}/{fuzzResult.attack_trials} ·{" "}
                      {fuzzResult.false_alarms === 0
                        ? copy.zeroFalseAlarms
                        : copy.falseAlarmsCount.replace(
                            "{n}",
                            String(fuzzResult.false_alarms)
                          )}
                    </p>
                  </div>

                  <div className="rounded-[28px] border border-[#0B2E22]/10 bg-white p-6 shadow-[0_18px_40px_-26px_rgba(11,46,34,0.18)]">
                    <p className="font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-[#0B2E22]/55">
                      {copy.normalScore}
                    </p>
                    <p className="mt-1.5 font-display text-5xl font-extrabold text-[#FF3B30]">
                      {fuzzResult.naive_baseline_pct}%
                    </p>
                    <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[#F1F2EE]">
                      <motion.div
                        initial={{ width: "0%" }}
                        animate={{ width: `${fuzzResult.naive_baseline_pct}%` }}
                        transition={{ type: "spring", stiffness: 120, damping: 20 }}
                        className="h-full rounded-full bg-[#FF3B30]"
                      />
                    </div>
                    <p className="mt-2.5 font-mono text-xs font-semibold text-[#0B2E22]/60">
                      {fuzzResult.engine} · {fuzzResult.seconds}s
                    </p>
                  </div>
                </div>

                <div className="rounded-[28px] border border-[#0B2E22]/10 bg-white p-6 shadow-[0_18px_40px_-26px_rgba(11,46,34,0.18)]">
                  <h3 className="mb-4 font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-[#0B2E22]/55">
                    {copy.fuzzClassGrid}
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {Object.entries(fuzzResult.per_class).map(([cls, [det, total]], idx) => {
                      const pct = Math.round((100 * det) / Math.max(1, total));
                      const perfect = det === total;
                      return (
                        <div
                          key={cls}
                          className="rounded-2xl border border-[#0B2E22]/10 bg-[#FAF9F6] p-3"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate font-mono font-bold text-[#0B2E22]">
                              {cls}
                            </span>
                            <span
                              className={`shrink-0 font-mono font-extrabold ${
                                perfect ? "text-[#15803D]" : "text-[#FF3B30]"
                              }`}
                            >
                              {det}/{total}
                            </span>
                          </div>
                          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#0B2E22]/8">
                            <motion.div
                              initial={{ width: "0%" }}
                              animate={{ width: `${pct}%` }}
                              transition={{
                                type: "spring",
                                stiffness: 140,
                                damping: 22,
                                delay: Math.min(0.4, idx * 0.025),
                              }}
                              className={`h-full rounded-full ${
                                perfect ? "bg-[#0B2E22]" : "bg-[#FF3B30]"
                              }`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: 1 Lakh Record Speed Test */}
      {tab === "bench" && (
        <div className="flex-1 overflow-y-auto p-5">
          <div className="mx-auto max-w-4xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-[28px] border border-[#0B2E22]/10 bg-white p-6 shadow-[0_18px_40px_-26px_rgba(11,46,34,0.18)]">
              <div className="max-w-xl">
                <h2 className="font-display text-base font-extrabold text-[#0B2E22]">
                  {t("redteam.benchTitle")}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#0B2E22]/65">
                  {copy.benchSubtitle}
                </p>
              </div>
              <MagneticButton
                variant="lime"
                size="md"
                hideIcon
                disabled={benchLoading}
                onClick={() => void handleRunBenchmark()}
              >
                {benchLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Gauge className="h-4 w-4" />
                )}
                {benchLoading ? copy.benchRunning : copy.benchBtn}
              </MagneticButton>
            </div>

            {benchResult && (
              <>
                {/* Deep Forest Hero Benchmark Card */}
                <div className="sakshi-dot-grid-dark relative overflow-hidden rounded-[28px] border border-white/10 bg-[#0B2E22] p-6 text-white shadow-[0_26px_60px_-28px_rgba(11,46,34,0.65)]">
                  <div className="pointer-events-none absolute -top-20 -right-20 h-60 w-60 rounded-full bg-[#14C8FF]/20 blur-3xl" />
                  <div className="relative z-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-2xl border border-[#E1FF04]/40 bg-[#E1FF04]/10 p-4">
                      <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#E1FF04]">
                        {copy.kpiAvg}
                      </p>
                      <p className="mt-1 font-display text-3xl font-extrabold text-[#E1FF04]">
                        {benchResult.verify_avg_ms.toFixed(3)} ms
                      </p>
                    </div>

                    <div className="rounded-2xl border border-white/12 bg-white/6 p-4">
                      <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-white/60">
                        {copy.kpiMax}
                      </p>
                      <p className="mt-1 font-display text-3xl font-extrabold text-white">
                        {benchResult.verify_max_ms.toFixed(3)} ms
                      </p>
                    </div>

                    <div className="rounded-2xl border border-white/12 bg-white/6 p-4">
                      <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-white/60">
                        {copy.kpiProof}
                      </p>
                      <p className="mt-1 font-display text-2xl font-extrabold text-[#14C8FF]">
                        {benchResult.proof_hashes} steps
                      </p>
                      <p className="mt-0.5 font-mono text-[10.5px] text-white/55">
                        {benchResult.proof_bytes} B
                      </p>
                    </div>

                    <div className="rounded-2xl border border-white/12 bg-white/6 p-4">
                      <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-white/60">
                        {copy.kpiQr}
                      </p>
                      <p className="mt-1 font-display text-2xl font-extrabold text-white">
                        {benchResult.qr_payload_chars} chars
                      </p>
                      <p className="mt-0.5 font-mono text-[10.5px] text-white/55">
                        {benchResult.checkpoint_bytes} B binary
                      </p>
                    </div>
                  </div>

                  {/* Race Against 2,000 ms Target */}
                  <div className="relative z-10 mt-6 rounded-2xl border border-white/12 bg-[#071F17] p-5">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-extrabold text-white">
                        {copy.targetBarTitle}
                      </h3>
                      <span
                        className={`rounded-full px-3 py-0.5 font-mono text-[10.5px] font-extrabold ${
                          benchResult.passed_under_2s
                            ? "bg-[#E1FF04] text-[#0B2E22]"
                            : "bg-[#FF3B30] text-white"
                        }`}
                      >
                        {benchResult.passed_under_2s ? t("redteam.benchPass") : "SLOW"}
                      </span>
                    </div>

                    <div className="space-y-4">
                      <div>
                        <div className="mb-1.5 flex justify-between font-mono text-xs font-bold">
                          <span className="text-[#14C8FF]">{copy.actualMaxLabel}</span>
                          <span className="text-[#E1FF04]">
                            {benchResult.verify_max_ms.toFixed(3)} ms
                          </span>
                        </div>
                        <div className="h-4 w-full overflow-hidden rounded-full bg-white/10">
                          <motion.div
                            initial={{ width: "0%" }}
                            animate={{
                              width: `${Math.min(
                                100,
                                Math.max(
                                  2,
                                  (benchResult.verify_max_ms / benchResult.target_ms) * 100
                                )
                              )}%`,
                            }}
                            transition={{ type: "spring", stiffness: 110, damping: 20 }}
                            className="h-full rounded-full bg-[#E1FF04]"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="mb-1.5 flex justify-between font-mono text-xs font-bold">
                          <span className="text-white/60">{copy.targetLabel}</span>
                          <span className="text-white/60">
                            {benchResult.target_ms.toFixed(0)} ms
                          </span>
                        </div>
                        <div className="h-4 w-full overflow-hidden rounded-full bg-white/10">
                          <motion.div
                            initial={{ width: "0%" }}
                            animate={{ width: "100%" }}
                            transition={{ duration: 0.9, ease: "easeOut" }}
                            className="h-full rounded-full bg-white/25"
                          />
                        </div>
                      </div>
                    </div>

                    <p className="mt-4 font-mono text-[11px] text-white/60">
                      {copy.buildNote
                        .replace("{build}", String(benchResult.build_total_s))
                        .replace("{sign}", String(benchResult.sign_checkpoint_ms))
                        .replace("{cons}", String(benchResult.consistency_verify_ms))}
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
