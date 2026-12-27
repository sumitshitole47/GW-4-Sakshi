"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { QRCodeSVG } from "qrcode.react";
import jsQR from "jsqr";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  KeyRound,
  Loader2,
  Lock,
  QrCode,
  RotateCcw,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Upload,
  WifiOff,
} from "lucide-react";
import {
  getFederationStatus,
  getFriendlyErrorMessage,
  getKeys,
  getMonitorStatus,
  restoreRedTeamState,
  runRedTeamAttack,
  type CheckpointDict,
} from "@/lib/api";
import {
  cacheTrustState,
  encodeCompactCheckpointQR,
  gossipCompareOffline,
  loadCachedTrustState,
  parseCompactCheckpointQR,
  verifyCheckpointOffline,
  type GossipResult,
  type OfflineCheckpoint,
} from "@/lib/crypto-offline";
import { useI18n, type Locale } from "@/lib/i18n";
import { buildVerifyQrUrl } from "@/lib/qr-link";
import { MagneticButton } from "./motion/MagneticButton";

type PhoneCheckpoint = OfflineCheckpoint & {
  qr_payload: string;
};

interface LocalCopy {
  stepHonest: string;
  stepFork: string;
  stepRestore: string;
  citizenA: string;
  citizenB: string;
  scanBtn: string;
  scanningLabel: string;
  offlineBadge: string;
  validSig: string;
  invalidSig: string;
  verifyingSig: string;
  unverifiedSig: string;
  consistentTitle: string;
  consistentDesc: string;
  forkTitle: string;
  forkDesc: string;
  needProofTitle: string;
  badSigTitle: string;
  diffOriginTitle: string;
  readyPrompt: string;
  customDrawerTitle: string;
  customDrawerHint: string;
  uploadPngA: string;
  uploadPngB: string;
  compareCustomBtn: string;
  decodeError: string;
  restoredToast: string;
  forkLoadedToast: string;
  honestLoadedToast: string;
  modeHonest: string;
  modeFork: string;
  sameSizeDiffRoot: string;
}

const LOCAL_COPY: Record<Locale, LocalCopy> = {
  en: {
    stepHonest: "1. Honest Checkpoints",
    stepFork: "2. Simulate Lying Server",
    stepRestore: "Restore",
    citizenA: "Citizen A — Pune",
    citizenB: "Citizen B — Village CSC",
    scanBtn: "Scan Neighbour's QR Offline",
    scanningLabel: "Scanning QR locally…",
    offlineBadge: "Zero Server Calls · Local Browser Math",
    validSig: "Valid Ed25519",
    invalidSig: "Invalid Signature",
    verifyingSig: "Checking…",
    unverifiedSig: "Key Missing",
    consistentTitle: "CONSISTENT — ONE SHARED TRUTH",
    consistentDesc:
      "Both phones verified valid Ed25519 signatures and hold the exact same tree size and Merkle root.",
    forkTitle: "FORK PROVEN OFFLINE!",
    forkDesc:
      "Same tree size, two different roots, both validly signed! The server showed different histories to two citizens.",
    needProofTitle: "Sizes Differ — Consistency Proof Needed",
    badSigTitle: "Signature Check Failed",
    diffOriginTitle: "Different Log Origins",
    readyPrompt: "Click “Scan Neighbour's QR Offline” to sweep and compare both phones locally.",
    customDrawerTitle: "Test With Your Own QR Strings / PNGs",
    customDrawerHint:
      "Paste two compact base64url QR payloads or upload two QR PNG screenshots. Decoded locally with jsQR.",
    uploadPngA: "Upload QR A PNG",
    uploadPngB: "Upload QR B PNG",
    compareCustomBtn: "Compare Custom QRs Offline",
    decodeError: "Could not decode a valid SAKSHI checkpoint QR from that input.",
    restoredToast: "Clean database restored and honest checkpoints loaded.",
    forkLoadedToast:
      "Lying server simulated! Citizen A and B now hold conflicting signed checkpoints.",
    honestLoadedToast: "Loaded matching honest checkpoints onto both phones.",
    modeHonest: "Honest State",
    modeFork: "Split-View Fork Active",
    sameSizeDiffRoot: "Same Size · Different Roots",
  },
  hi: {
    stepHonest: "1. ईमानदार चेकपॉइंट",
    stepFork: "2. झूठा सर्वर सिमुलेट करें",
    stepRestore: "पुनर्स्थापित करें",
    citizenA: "नागरिक A — पुणे",
    citizenB: "नागरिक B — ग्राम CSC",
    scanBtn: "पड़ोसी का QR ऑफ़लाइन स्कैन करें",
    scanningLabel: "QR स्थानीय रूप से स्कैन हो रहा है…",
    offlineBadge: "शून्य सर्वर कॉल · ब्राउज़र में सत्यापन",
    validSig: "वैध Ed25519",
    invalidSig: "अवैध हस्ताक्षर",
    verifyingSig: "जाँच जारी…",
    unverifiedSig: "कुंजी अनुपलब्ध",
    consistentTitle: "एकसमान — एक ही साझा सच",
    consistentDesc:
      "दोनों फ़ोनों ने वैध Ed25519 हस्ताक्षर सत्यापित किए और दोनों के पास समान ट्री आकार और मर्कल रूट है।",
    forkTitle: "ऑफ़लाइन फ़ॉर्क साबित हुआ!",
    forkDesc:
      "समान ट्री आकार, दो अलग-अलग रूट, दोनों वैध रूप से हस्ताक्षरित! सर्वर ने दो नागरिकों को अलग इतिहास दिखाया।",
    needProofTitle: "आकार अलग — कंसिस्टेंसी प्रूफ़ आवश्यक",
    badSigTitle: "हस्ताक्षर जाँच विफल",
    diffOriginTitle: "अलग-अलग लॉग स्रोत",
    readyPrompt: "दोनों फ़ोनों की स्थानीय तुलना के लिए “पड़ोसी का QR ऑफ़लाइन स्कैन करें” दबाएँ।",
    customDrawerTitle: "अपनी QR स्ट्रिंग्स / PNG से जाँचें",
    customDrawerHint:
      "दो base64url QR पेलोड पेस्ट करें या दो QR PNG अपलोड करें। jsQR से स्थानीय रूप से डिकोड होगा।",
    uploadPngA: "QR A PNG अपलोड",
    uploadPngB: "QR B PNG अपलोड",
    compareCustomBtn: "कस्टम QR ऑफ़लाइन तुलना करें",
    decodeError: "इस इनपुट से वैध साक्षी चेकपॉइंट QR डिकोड नहीं हो सका।",
    restoredToast: "स्वच्छ डेटाबेस बहाल किया गया और ईमानदार चेकपॉइंट लोड हुए।",
    forkLoadedToast:
      "झूठा सर्वर सिमुलेट हो गया! नागरिक A और B के पास अब विरोधाभासी हस्ताक्षरित चेकपॉइंट हैं।",
    honestLoadedToast: "दोनों फ़ोनों पर समान ईमानदार चेकपॉइंट लोड हुए।",
    modeHonest: "ईमानदार स्थिति",
    modeFork: "स्प्लिट-व्यू फ़ॉर्क सक्रिय",
    sameSizeDiffRoot: "समान आकार · अलग रूट",
  },
  mr: {
    stepHonest: "1. प्रामाणिक चेकपॉइंट",
    stepFork: "2. खोटा सर्व्हर सिम्युलेट करा",
    stepRestore: "पुनर्संचयित करा",
    citizenA: "नागरिक A — पुणे",
    citizenB: "नागरिक B — ग्राम CSC",
    scanBtn: "शेजाऱ्याचा QR ऑफलाइन स्कॅन करा",
    scanningLabel: "QR स्थानिकरीत्या स्कॅन होत आहे…",
    offlineBadge: "शून्य सर्व्हर कॉल · ब्राउझरमध्ये पडताळणी",
    validSig: "वैध Ed25519",
    invalidSig: "अवैध स्वाक्षरी",
    verifyingSig: "तपासत आहे…",
    unverifiedSig: "की उपलब्ध नाही",
    consistentTitle: "सुसंगत — एकच सामायिक सत्य",
    consistentDesc:
      "दोन्ही फोननी वैध Ed25519 स्वाक्षऱ्या पडताळल्या असून दोघांकडे समान ट्री आकार आणि मर्कल रूट आहे.",
    forkTitle: "ऑफलाइन फोर्क सिद्ध झाला!",
    forkDesc:
      "समान ट्री आकार, दोन वेगवेगळे रूट्स, दोन्ही वैधरीत्या स्वाक्षरीकृत! सर्व्हरने दोन नागरिकांना वेगळा इतिहास दाखवला.",
    needProofTitle: "आकार वेगळा — सुसंगतता पुरावा आवश्यक",
    badSigTitle: "स्वाक्षरी तपासणी अयशस्वी",
    diffOriginTitle: "वेगळे लॉग स्रोत",
    readyPrompt: "दोन्ही फोनची स्थानिक तुलना करण्यासाठी “शेजाऱ्याचा QR ऑफलाइन स्कॅन करा” दाबा.",
    customDrawerTitle: "तुमच्या स्वतःच्या QR स्ट्रिंग्स / PNG ने तपासा",
    customDrawerHint:
      "दोन base64url QR पेलोड पेस्ट करा किंवा दोन QR PNG अपलोड करा. jsQR ने स्थानिकरीत्या डीकोड होईल.",
    uploadPngA: "QR A PNG अपलोड",
    uploadPngB: "QR B PNG अपलोड",
    compareCustomBtn: "कस्टम QR ऑफलाइन तुलना करा",
    decodeError: "या इनपुटमधून वैध साक्षी चेकपॉइंट QR डीकोड करता आला नाही.",
    restoredToast: "स्वच्छ डेटाबेस पुनर्संचयित केला आणि प्रामाणिक चेकपॉइंट लोड केले.",
    forkLoadedToast:
      "खोटा सर्व्हर सिम्युलेट झाला! नागरिक A आणि B कडे आता परस्परविरोधी स्वाक्षरीकृत चेकपॉइंट आहेत.",
    honestLoadedToast: "दोन्ही फोनवर समान प्रामाणिक चेकपॉइंट लोड केले.",
    modeHonest: "प्रामाणिक स्थिती",
    modeFork: "स्प्लिट-व्ह्यू फोर्क सक्रिय",
    sameSizeDiffRoot: "समान आकार · वेगळे रूट्स",
  },
};

function toPhoneCheckpoint(cp: CheckpointDict): PhoneCheckpoint {
  const offline: OfflineCheckpoint = {
    origin: cp.origin,
    key_id: cp.key_id,
    size: cp.size,
    root_hex: cp.root_hex,
    ts: cp.ts,
    sig_hex: cp.sig_hex,
  };
  return {
    ...offline,
    qr_payload: cp.qr_payload || encodeCompactCheckpointQR(offline),
  };
}

function truncateHash(hex: string, head = 10, tail = 8): string {
  if (!hex) return "—";
  if (hex.length <= head + tail + 3) return hex;
  return `${hex.slice(0, head)}…${hex.slice(-tail)}`;
}

function lookupKeyForCp(
  cp: OfflineCheckpoint,
  keyMap: Record<string, string>
): string | null {
  return (
    keyMap[`${cp.origin}:${cp.key_id}`] ??
    keyMap[`LOG:${cp.origin}:${cp.key_id}`] ??
    keyMap[cp.key_id] ??
    keyMap[cp.origin] ??
    null
  );
}

async function decodeQrFromImageFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to read image file"));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Invalid image file"));
    el.src = dataUrl;
  });

  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const decoded = jsQR(imageData.data, imageData.width, imageData.height);
  if (!decoded?.data) {
    throw new Error("No QR code detected in image");
  }
  return decoded.data;
}

interface PhoneFrameProps {
  title: string;
  subtitle: string;
  checkpoint: PhoneCheckpoint | null;
  sigStatus: "valid" | "invalid" | "missing" | "checking" | "idle";
  isFork: boolean;
  isScanning: boolean;
  verdictStatus: GossipResult["status"] | null;
  copy: LocalCopy;
  sizeLabel: string;
  rootLabel: string;
}

function PhoneFrame({
  title,
  subtitle,
  checkpoint,
  sigStatus,
  isFork,
  isScanning,
  verdictStatus,
  copy,
  sizeLabel,
  rootLabel,
}: PhoneFrameProps) {
  const showForkShake = verdictStatus === "FORK";
  const showOkPulse = verdictStatus === "OK";

  return (
    <motion.div
      key={showForkShake ? "fork-shake" : showOkPulse ? "ok-pulse" : "idle"}
      animate={
        showForkShake
          ? { x: [0, -10, 10, -7, 7, -3, 3, 0] }
          : showOkPulse
            ? { scale: [1, 1.015, 1] }
            : { x: 0, scale: 1 }
      }
      transition={
        showForkShake
          ? { duration: 0.48, ease: "easeInOut" }
          : { duration: 0.42, ease: "easeOut" }
      }
      className={`mx-auto w-full max-w-[370px] rounded-[36px] border-[3px] p-2.5 shadow-[0_28px_60px_-26px_rgba(11,46,34,0.45)] transition-colors ${
        isFork || showForkShake
          ? "border-[#FF3B30] bg-[#1C0A09]"
          : showOkPulse
            ? "border-[#E1FF04] bg-[#0B2E22]"
            : "border-[#0B2E22] bg-[#0B2E22]"
      }`}
    >
      {/* Realistic Top Notch */}
      <div className="mb-2 flex justify-center">
        <div className="flex h-4 w-24 items-center justify-center gap-2 rounded-full bg-black/45">
          <span className="h-1.5 w-8 rounded-full bg-white/15" />
          <span className="h-2 w-2 rounded-full bg-[#14C8FF]/55" />
        </div>
      </div>

      {/* Crisp White Inner Phone Screen */}
      <div className="flex flex-col rounded-[26px] bg-white p-4">
        <div className="flex items-start justify-between gap-2 border-b border-[#0B2E22]/8 pb-3">
          <div className="flex min-w-0 items-center gap-2">
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                isFork ? "bg-[#FF3B30]/12 text-[#FF3B30]" : "bg-[#0B2E22] text-[#E1FF04]"
              }`}
            >
              <Smartphone className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate font-display text-xs font-extrabold text-[#0B2E22]">
                {title}
              </h3>
              <p className="truncate text-[10px] text-[#0B2E22]/55">{subtitle}</p>
            </div>
          </div>

          {sigStatus === "valid" && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#0B2E22] px-2 py-0.5 font-mono text-[9.5px] font-bold text-[#E1FF04]">
              <CheckCircle2 className="h-2.5 w-2.5" />
              {copy.validSig}
            </span>
          )}
          {sigStatus === "invalid" && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#FF3B30] px-2 py-0.5 font-mono text-[9.5px] font-bold text-white">
              <AlertTriangle className="h-2.5 w-2.5" />
              {copy.invalidSig}
            </span>
          )}
          {sigStatus === "missing" && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-mono text-[9.5px] font-bold text-amber-900">
              <KeyRound className="h-2.5 w-2.5" />
              {copy.unverifiedSig}
            </span>
          )}
          {sigStatus === "checking" && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#F1F2EE] px-2 py-0.5 font-mono text-[9.5px] font-bold text-[#0B2E22]/70">
              <Loader2 className="h-2.5 w-2.5 animate-spin" />
              {copy.verifyingSig}
            </span>
          )}
        </div>

        {/* Scannable QR Stage + Animated Cyan Laser Sweep */}
        <div className="relative mt-3.5 flex flex-col items-center justify-center overflow-hidden rounded-2xl border border-[#0B2E22]/10 bg-[#FAF9F6] p-4">
          {checkpoint ? (
            <div className="relative rounded-2xl border border-[#0B2E22]/10 bg-white p-3 shadow-xs">
              <QRCodeSVG
                value={buildVerifyQrUrl({ checkpointPayload: checkpoint.qr_payload })}
                size={156}
                level="L"
                includeMargin={true}
                fgColor="#0B2E22"
                bgColor="#FFFFFF"
              />

              {/* Electric Cyan Laser Sweep */}
              <AnimatePresence>
                {isScanning && (
                  <motion.div
                    initial={{ top: "4%", opacity: 0 }}
                    animate={{ top: ["4%", "92%"], opacity: [0.95, 1, 0.9] }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.35, ease: "easeInOut" }}
                    className="pointer-events-none absolute inset-x-1 h-1 rounded-full bg-[#14C8FF] shadow-[0_0_16px_4px_rgba(20,200,255,0.75)]"
                  />
                )}
              </AnimatePresence>
            </div>
          ) : (
            <div className="flex h-[170px] w-[170px] items-center justify-center rounded-2xl border border-dashed border-[#0B2E22]/20 bg-white text-[#0B2E22]/30">
              <QrCode className="h-10 w-10" />
            </div>
          )}

          {checkpoint && (
            <p className="mt-2 font-mono text-[10px] font-bold text-[#0B2E22]/55">
              {checkpoint.qr_payload.length} chars · {checkpoint.key_id}
            </p>
          )}
        </div>

        {/* Metadata Pills */}
        <div className="mt-3 space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F1F2EE] px-3 py-1.5">
            <span className="font-semibold text-[#0B2E22]/60">Origin</span>
            <span className="truncate font-mono font-bold text-[#0B2E22]">
              {checkpoint?.origin ?? "—"}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F1F2EE] px-3 py-1.5">
            <span className="font-semibold text-[#0B2E22]/60">{sizeLabel}</span>
            <span className="font-mono font-extrabold text-[#0B2E22]">
              {checkpoint ? checkpoint.size : "—"}
            </span>
          </div>
          <div
            className={`flex items-center justify-between gap-2 rounded-xl px-3 py-1.5 ${
              isFork
                ? "border border-[#FF3B30]/40 bg-[#FF3B30]/10"
                : "bg-[#0B2E22] text-white"
            }`}
          >
            <span className={`font-semibold ${isFork ? "text-[#B42318]" : "text-white/70"}`}>
              {rootLabel}
            </span>
            <span
              className={`font-mono font-extrabold ${
                isFork ? "text-[#FF3B30]" : "text-[#14C8FF]"
              }`}
            >
              {checkpoint ? truncateHash(checkpoint.root_hex, 8, 6) : "—"}
            </span>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export function QrGossipWitness() {
  const { t, locale } = useI18n();
  const copy = LOCAL_COPY[locale];

  const [cpA, setCpA] = useState<PhoneCheckpoint | null>(null);
  const [cpB, setCpB] = useState<PhoneCheckpoint | null>(null);
  const [keyMap, setKeyMap] = useState<Record<string, string>>({});
  const [sigA, setSigA] = useState<"valid" | "invalid" | "missing" | "checking" | "idle">("idle");
  const [sigB, setSigB] = useState<"valid" | "invalid" | "missing" | "checking" | "idle">("idle");

  const [verdict, setVerdict] = useState<GossipResult | null>(null);
  const [verdictMs, setVerdictMs] = useState<number | null>(null);
  const [isForkScenario, setIsForkScenario] = useState(false);
  const [isScanning, setIsScanning] = useState(false);

  const [loading, setLoading] = useState<"init" | "honest" | "fork" | "restore" | "compare" | null>("init");
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [customQrA, setCustomQrA] = useState("");
  const [customQrB, setCustomQrB] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);
  const [customVerdict, setCustomVerdict] = useState<GossipResult | null>(null);
  const [customMs, setCustomMs] = useState<number | null>(null);
  const fileInputARef = useRef<HTMLInputElement | null>(null);
  const fileInputBRef = useRef<HTMLInputElement | null>(null);

  const buildKeyMap = useCallback(
    (keys: Array<{ entity: string; key_id: string; public_key_hex: string }>) => {
      const next: Record<string, string> = {};
      for (const k of keys) {
        const cleanEntity = k.entity.startsWith("LOG:")
          ? k.entity.slice(4)
          : k.entity;
        next[k.key_id] = k.public_key_hex;
        next[k.entity] = k.public_key_hex;
        next[cleanEntity] = k.public_key_hex;
        next[`${k.entity}:${k.key_id}`] = k.public_key_hex;
        next[`${cleanEntity}:${k.key_id}`] = k.public_key_hex;
      }
      return next;
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    async function verifyCards() {
      if (!cpA) {
        setSigA("idle");
      } else {
        const pubA = lookupKeyForCp(cpA, keyMap);
        if (!pubA) {
          setSigA("missing");
        } else {
          setSigA("checking");
          const ok = await verifyCheckpointOffline(cpA, pubA);
          if (!cancelled) setSigA(ok ? "valid" : "invalid");
        }
      }

      if (!cpB) {
        setSigB("idle");
      } else {
        const pubB = lookupKeyForCp(cpB, keyMap);
        if (!pubB) {
          setSigB("missing");
        } else {
          setSigB("checking");
          const ok = await verifyCheckpointOffline(cpB, pubB);
          if (!cancelled) setSigB(ok ? "valid" : "invalid");
        }
      }
    }
    void verifyCards();
    return () => {
      cancelled = true;
    };
  }, [cpA, cpB, keyMap]);

  const loadHonestCheckpoints = useCallback(
    async (mode: "init" | "honest" | "restore" = "honest") => {
      setLoading(mode);
      setError(null);
      setVerdict(null);
      setVerdictMs(null);
      setIsForkScenario(false);
      try {
        const [keysRes, monRes, fedRes] = await Promise.all([
          getKeys(),
          getMonitorStatus().catch(() => null),
          getFederationStatus().catch(() => null),
        ]);
        const nextKeys = buildKeyMap(keysRes.keys);
        setKeyMap(nextKeys);

        const rawCp =
          fedRes?.mh?.checkpoint ?? monRes?.accepted_checkpoint ?? null;
        if (rawCp) {
          const phoneCp = toPhoneCheckpoint(rawCp);
          setCpA(phoneCp);
          setCpB(phoneCp);
          cacheTrustState(keysRes.keys, phoneCp);
        } else {
          cacheTrustState(keysRes.keys, null);
        }
        if (mode === "honest") {
          setStatusNotice(copy.honestLoadedToast);
        }
      } catch (err) {
        const cached = loadCachedTrustState();
        if (Object.keys(cached.keys).length > 0 && cached.latestCheckpoint) {
          setKeyMap(cached.keys);
          const phoneCp: PhoneCheckpoint = {
            ...cached.latestCheckpoint,
            qr_payload: encodeCompactCheckpointQR(cached.latestCheckpoint),
          };
          setCpA(phoneCp);
          setCpB(phoneCp);
        } else {
          setError(getFriendlyErrorMessage(err));
        }
      } finally {
        setLoading(null);
      }
    },
    [buildKeyMap, copy.honestLoadedToast]
  );

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const [keysRes, monRes, fedRes] = await Promise.all([
          getKeys(),
          getMonitorStatus().catch(() => null),
          getFederationStatus().catch(() => null),
        ]);
        if (cancelled) return;
        const nextKeys = buildKeyMap(keysRes.keys);
        setKeyMap(nextKeys);

        const rawCp =
          fedRes?.mh?.checkpoint ?? monRes?.accepted_checkpoint ?? null;
        if (rawCp) {
          const phoneCp = toPhoneCheckpoint(rawCp);
          setCpA(phoneCp);
          setCpB(phoneCp);
          cacheTrustState(keysRes.keys, phoneCp);
        } else {
          cacheTrustState(keysRes.keys, null);
        }
      } catch (err) {
        if (cancelled) return;
        const cached = loadCachedTrustState();
        if (Object.keys(cached.keys).length > 0 && cached.latestCheckpoint) {
          setKeyMap(cached.keys);
          const phoneCp: PhoneCheckpoint = {
            ...cached.latestCheckpoint,
            qr_payload: encodeCompactCheckpointQR(cached.latestCheckpoint),
          };
          setCpA(phoneCp);
          setCpB(phoneCp);
        } else {
          setError(getFriendlyErrorMessage(err));
        }
      } finally {
        if (!cancelled) setLoading(null);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [buildKeyMap]);

  const handleSimulateFork = async () => {
    setLoading("fork");
    setError(null);
    setVerdict(null);
    setVerdictMs(null);
    setStatusNotice(null);
    try {
      const [keysRes, attackRes] = await Promise.all([
        getKeys(),
        runRedTeamAttack("split_view_fork"),
      ]);
      const nextKeys = buildKeyMap(keysRes.keys);
      setKeyMap(nextKeys);

      const cA = attackRes.sakshi_verdict.checkpoint_a;
      const cB = attackRes.sakshi_verdict.checkpoint_b;
      if (cA && cB) {
        const phoneA = toPhoneCheckpoint(cA);
        const phoneB = toPhoneCheckpoint(cB);
        setCpA(phoneA);
        setCpB(phoneB);
        setIsForkScenario(true);
        setStatusNotice(copy.forkLoadedToast);
        cacheTrustState(keysRes.keys, phoneA);
      } else {
        setError("Server did not return checkpoint_a / checkpoint_b for split-view fork.");
      }
    } catch (err) {
      setError(getFriendlyErrorMessage(err));
    } finally {
      setLoading(null);
    }
  };

  const handleRestore = async () => {
    setLoading("restore");
    setError(null);
    setVerdict(null);
    setVerdictMs(null);
    setStatusNotice(null);
    try {
      await restoreRedTeamState();
      await loadHonestCheckpoints("restore");
      setStatusNotice(copy.restoredToast);
    } catch (err) {
      setError(getFriendlyErrorMessage(err));
      setLoading(null);
    }
  };

  // 350ms cyan laser sweep visual before running pure-browser gossipCompareOffline()
  const handleScanOffline = async () => {
    if (!cpA || !cpB) return;
    setLoading("compare");
    setIsScanning(true);
    setError(null);
    try {
      await new Promise((r) => window.setTimeout(r, 350));
      const t0 = performance.now();
      const result = await gossipCompareOffline(cpA, cpB, keyMap);
      const elapsed = performance.now() - t0;
      setVerdict(result);
      setVerdictMs(elapsed);
    } finally {
      setIsScanning(false);
      setLoading(null);
    }
  };

  const handleCustomCompare = async () => {
    setCustomError(null);
    setCustomVerdict(null);
    setCustomMs(null);
    try {
      const parsedA = parseCompactCheckpointQR(customQrA.trim());
      const parsedB = parseCompactCheckpointQR(customQrB.trim());
      const t0 = performance.now();
      const res = await gossipCompareOffline(parsedA, parsedB, keyMap);
      setCustomMs(performance.now() - t0);
      setCustomVerdict(res);
    } catch (err) {
      setCustomError(
        err instanceof Error ? `${copy.decodeError} (${err.message})` : copy.decodeError
      );
    }
  };

  const handleFileUpload = async (
    file: File | undefined,
    target: "a" | "b"
  ) => {
    if (!file) return;
    setCustomError(null);
    try {
      const qrText = await decodeQrFromImageFile(file);
      if (target === "a") setCustomQrA(qrText);
      else setCustomQrB(qrText);
    } catch (err) {
      setCustomError(
        err instanceof Error ? `${copy.decodeError} (${err.message})` : copy.decodeError
      );
    }
  };

  const rootsDiffer = useMemo(() => {
    if (!cpA || !cpB) return false;
    return (
      cpA.origin === cpB.origin &&
      cpA.size === cpB.size &&
      cpA.root_hex.toLowerCase() !== cpB.root_hex.toLowerCase()
    );
  }, [cpA, cpB]);

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[#F1F2EE] p-4 sm:p-6">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
        {/* Top Floating Header & 1-2-3 Magnetic Pill Flow */}
        <div className="rounded-[28px] border border-[#0B2E22]/10 bg-white p-5 shadow-[0_18px_40px_-28px_rgba(11,46,34,0.18)]">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-xl font-extrabold tracking-tight text-[#0B2E22]">
                  {t("gossip.title")}
                </h1>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 font-mono text-[10.5px] font-extrabold ${
                    isForkScenario || rootsDiffer
                      ? "bg-[#FF3B30] text-white"
                      : "bg-[#0B2E22] text-[#E1FF04]"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isForkScenario || rootsDiffer
                        ? "animate-pulse bg-white"
                        : "bg-[#E1FF04]"
                    }`}
                  />
                  {isForkScenario || rootsDiffer ? copy.modeFork : copy.modeHonest}
                </span>
              </div>
              <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#0B2E22]/68 sm:text-sm">
                {t("gossip.subtitle")}
              </p>
            </div>

            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#0B2E22]/12 bg-[#F1F2EE] px-3.5 py-1.5 font-mono text-[11px] font-bold text-[#0B2E22]">
              <WifiOff className="h-3.5 w-3.5 text-[#15803D]" />
              {copy.offlineBadge}
            </span>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-[#0B2E22]/8 pt-4">
            <MagneticButton
              variant="white"
              size="sm"
              hideIcon
              disabled={loading !== null}
              onClick={() => void loadHonestCheckpoints("honest")}
            >
              {loading === "honest" || loading === "init" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#15803D]" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-[#15803D]" />
              )}
              {copy.stepHonest}
            </MagneticButton>

            <button
              type="button"
              onClick={() => void handleSimulateFork()}
              disabled={loading !== null}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#FF3B30] px-4 py-2 text-xs font-extrabold text-white shadow-[0_12px_28px_-12px_rgba(255,59,48,0.65)] transition hover:bg-[#E03227] disabled:opacity-50"
            >
              {loading === "fork" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5" />
              )}
              {copy.stepFork}
            </button>

            <div className="ml-auto">
              <MagneticButton
                variant="ghost"
                size="sm"
                hideIcon
                disabled={loading !== null}
                onClick={() => void handleRestore()}
              >
                {loading === "restore" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                {copy.stepRestore}
              </MagneticButton>
            </div>
          </div>
        </div>

        {/* Inline Alerts */}
        {error && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-[#FF3B30]/35 bg-[#FFF5F5] px-4 py-3 text-xs font-bold text-[#B42318]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF3B30]" />
            <span>{error}</span>
          </div>
        )}
        {statusNotice && !error && (
          <div className="flex items-center gap-2 rounded-full border border-[#0B2E22]/10 bg-white px-4 py-2.5 text-xs font-bold text-[#0B2E22] shadow-2xs">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
            <span>{statusNotice}</span>
          </div>
        )}

        {/* Evidence Verdict Banner */}
        <AnimatePresence mode="wait">
          {verdict ? (
            <motion.div
              key={`verdict-${verdict.status}`}
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={
                verdict.status === "FORK"
                  ? { opacity: 1, y: 0, scale: 1, x: [0, -6, 6, -4, 4, 0] }
                  : { opacity: 1, y: 0, scale: 1 }
              }
              exit={{ opacity: 0, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 360, damping: 24 }}
              className={`rounded-[28px] border px-6 py-4 shadow-lg ${
                verdict.status === "OK"
                  ? "border-[#E1FF04]/60 bg-[#0B2E22] text-white"
                  : verdict.status === "FORK"
                    ? "border-[#FF3B30] bg-[#FF3B30] text-white shadow-[0_20px_50px_-18px_rgba(255,59,48,0.65)]"
                    : "border-amber-300 bg-amber-50 text-amber-950"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3.5">
                  {verdict.status === "OK" ? (
                    <motion.div
                      animate={{ scale: [1, 1.12, 1] }}
                      transition={{ duration: 0.7 }}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#E1FF04] text-[#0B2E22]"
                    >
                      <Lock className="h-5 w-5" />
                    </motion.div>
                  ) : verdict.status === "FORK" ? (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white text-[#FF3B30]">
                      <ShieldAlert className="h-5 w-5" />
                    </div>
                  ) : (
                    <AlertTriangle className="mt-0.5 h-7 w-7 shrink-0 text-amber-600" />
                  )}
                  <div>
                    <h2
                      className={`font-display text-lg font-extrabold tracking-tight ${
                        verdict.status === "OK" ? "text-[#E1FF04]" : ""
                      }`}
                    >
                      {verdict.status === "OK"
                        ? copy.consistentTitle
                        : verdict.status === "FORK"
                          ? copy.forkTitle
                          : verdict.status === "NEED_PROOF"
                            ? copy.needProofTitle
                            : verdict.status === "DIFFERENT_ORIGIN"
                              ? copy.diffOriginTitle
                              : copy.badSigTitle}
                    </h2>
                    <p className="mt-0.5 text-xs leading-snug opacity-90 sm:text-sm">
                      {verdict.status === "OK"
                        ? copy.consistentDesc
                        : verdict.status === "FORK"
                          ? copy.forkDesc
                          : verdict.explanation}
                    </p>
                  </div>
                </div>

                {verdictMs !== null && (
                  <div
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 font-mono text-xs font-extrabold ${
                      verdict.status === "OK"
                        ? "bg-white/12 text-[#14C8FF]"
                        : "bg-white/20 text-white"
                    }`}
                  >
                    <Cpu className="h-3.5 w-3.5" />
                    {verdictMs.toFixed(2)} ms · 0 API
                  </div>
                )}
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="ready"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex items-center justify-center rounded-full border border-dashed border-[#0B2E22]/20 bg-white px-5 py-3 text-center text-xs font-semibold text-[#0B2E22]/65"
            >
              {copy.readyPrompt}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Center Stage: Two Stylized Phone Frames + Cyan Scan Action */}
        <div className="grid items-center gap-5 lg:grid-cols-[1fr_auto_1fr]">
          <PhoneFrame
            title={copy.citizenA}
            subtitle={t("gossip.qrALabel")}
            checkpoint={cpA}
            sigStatus={sigA}
            isFork={rootsDiffer}
            isScanning={isScanning}
            verdictStatus={verdict?.status ?? null}
            copy={copy}
            sizeLabel={t("gossip.sizeLabel")}
            rootLabel={t("gossip.rootLabel")}
          />

          <div className="flex flex-col items-center justify-center gap-3">
            {rootsDiffer && (
              <motion.span
                animate={{ scale: [1, 1.04, 1] }}
                transition={{ duration: 1.6, repeat: Infinity }}
                className="rounded-full bg-[#FF3B30] px-3.5 py-1 font-mono text-[10.5px] font-extrabold text-white shadow-md"
              >
                {copy.sameSizeDiffRoot}
              </motion.span>
            )}
            <motion.button
              type="button"
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.96 }}
              onClick={() => void handleScanOffline()}
              disabled={!cpA || !cpB || loading !== null}
              className="inline-flex cursor-pointer flex-col items-center gap-2.5 rounded-[28px] border border-white/15 bg-[#0B2E22] px-6 py-5 text-center text-xs font-extrabold text-white shadow-[0_22px_50px_-20px_rgba(11,46,34,0.65)] transition hover:bg-[#144333] disabled:opacity-50"
            >
              <span
                className={`flex h-12 w-12 items-center justify-center rounded-2xl ${
                  isScanning
                    ? "bg-[#14C8FF] text-[#0B2E22] shadow-[0_0_24px_rgba(20,200,255,0.8)]"
                    : "bg-[#E1FF04] text-[#0B2E22]"
                }`}
              >
                {loading === "compare" ? (
                  <ScanLine className="h-6 w-6 animate-pulse" />
                ) : (
                  <ScanLine className="h-6 w-6" />
                )}
              </span>
              <span className="max-w-[148px] leading-snug">
                {isScanning ? copy.scanningLabel : copy.scanBtn}
              </span>
            </motion.button>
          </div>

          <PhoneFrame
            title={copy.citizenB}
            subtitle={t("gossip.qrBLabel")}
            checkpoint={cpB}
            sigStatus={sigB}
            isFork={rootsDiffer}
            isScanning={isScanning}
            verdictStatus={verdict?.status ?? null}
            copy={copy}
            sizeLabel={t("gossip.sizeLabel")}
            rootLabel={t("gossip.rootLabel")}
          />
        </div>

        {/* Sleek Collapsible Custom QR Strings / PNGs Drawer */}
        <div className="overflow-hidden rounded-[28px] border border-[#0B2E22]/10 bg-white shadow-[0_14px_34px_-24px_rgba(11,46,34,0.16)]">
          <button
            type="button"
            onClick={() => setDrawerOpen((prev) => !prev)}
            className="flex w-full cursor-pointer items-center justify-between px-5 py-3.5 text-left transition hover:bg-[#FAF9F6]"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F1F2EE] text-[#0B2E22]">
                <QrCode className="h-3.5 w-3.5" />
              </span>
              <span className="font-display text-sm font-extrabold text-[#0B2E22]">
                {copy.customDrawerTitle}
              </span>
            </div>
            {drawerOpen ? (
              <ChevronUp className="h-4 w-4 text-[#0B2E22]/55" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#0B2E22]/55" />
            )}
          </button>

          <AnimatePresence initial={false}>
            {drawerOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.24 }}
                className="overflow-hidden border-t border-[#0B2E22]/8"
              >
                <div className="space-y-4 bg-[#FAF9F6] p-5">
                  <p className="text-xs text-[#0B2E22]/65">{copy.customDrawerHint}</p>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-extrabold text-[#0B2E22]">
                          {t("gossip.qrALabel")}
                        </label>
                        <input
                          ref={fileInputARef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) =>
                            void handleFileUpload(e.target.files?.[0], "a")
                          }
                        />
                        <button
                          type="button"
                          onClick={() => fileInputARef.current?.click()}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#0B2E22]/15 bg-white px-3 py-1 text-[11px] font-bold text-[#0B2E22] hover:bg-[#0B2E22] hover:text-[#E1FF04]"
                        >
                          <Upload className="h-3 w-3" />
                          {copy.uploadPngA}
                        </button>
                      </div>
                      <textarea
                        value={customQrA}
                        onChange={(e) => setCustomQrA(e.target.value)}
                        placeholder={t("gossip.pastePlaceholder")}
                        rows={3}
                        className="w-full rounded-2xl border border-[#0B2E22]/12 bg-white p-3 font-mono text-xs text-[#0B2E22] focus:border-[#0B2E22] focus:outline-none"
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-extrabold text-[#0B2E22]">
                          {t("gossip.qrBLabel")}
                        </label>
                        <input
                          ref={fileInputBRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) =>
                            void handleFileUpload(e.target.files?.[0], "b")
                          }
                        />
                        <button
                          type="button"
                          onClick={() => fileInputBRef.current?.click()}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#0B2E22]/15 bg-white px-3 py-1 text-[11px] font-bold text-[#0B2E22] hover:bg-[#0B2E22] hover:text-[#E1FF04]"
                        >
                          <Upload className="h-3 w-3" />
                          {copy.uploadPngB}
                        </button>
                      </div>
                      <textarea
                        value={customQrB}
                        onChange={(e) => setCustomQrB(e.target.value)}
                        placeholder={t("gossip.pastePlaceholder")}
                        rows={3}
                        className="w-full rounded-2xl border border-[#0B2E22]/12 bg-white p-3 font-mono text-xs text-[#0B2E22] focus:border-[#0B2E22] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <MagneticButton
                      variant="dark"
                      size="sm"
                      hideIcon
                      disabled={!customQrA.trim() || !customQrB.trim()}
                      onClick={() => void handleCustomCompare()}
                    >
                      <ScanLine className="h-3.5 w-3.5 text-[#E1FF04]" />
                      {copy.compareCustomBtn}
                    </MagneticButton>
                    {cpA && cpB && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomQrA(cpA.qr_payload);
                          setCustomQrB(cpB.qr_payload);
                          setCustomError(null);
                        }}
                        className="cursor-pointer rounded-full border border-[#0B2E22]/15 bg-white px-3.5 py-2 text-xs font-bold text-[#0B2E22] hover:bg-[#F1F2EE]"
                      >
                        Fill Current A & B
                      </button>
                    )}
                  </div>

                  {customError && (
                    <div className="rounded-2xl border border-[#FF3B30]/35 bg-[#FFF5F5] px-3.5 py-2.5 text-xs font-bold text-[#B42318]">
                      {customError}
                    </div>
                  )}

                  {customVerdict && (
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs font-extrabold ${
                        customVerdict.status === "OK"
                          ? "bg-[#0B2E22] text-[#E1FF04]"
                          : customVerdict.status === "FORK"
                            ? "bg-[#FF3B30] text-white"
                            : "bg-amber-100 text-amber-950"
                      }`}
                    >
                      <span>
                        {customVerdict.status}: {customVerdict.explanation}
                      </span>
                      {customMs !== null && (
                        <span className="font-mono">{customMs.toFixed(2)} ms</span>
                      )}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <p className="text-center text-xs font-medium text-[#0B2E22]/55">
          {t("gossip.explain")}
        </p>
      </div>
    </div>
  );
}
