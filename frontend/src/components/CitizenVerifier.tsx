"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { QRCodeSVG } from "qrcode.react";
import jsQR from "jsqr";
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  ExternalLink,
  EyeOff,
  FileCode2,
  FileText,
  GitFork,
  History,
  Info,
  Loader2,
  Lock,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Upload,
  WifiOff,
  X,
  XCircle,
} from "lucide-react";
import {
  createDisclosure,
  getDemoHolderToken,
  getFriendlyErrorMessage,
  getRecordProof,
  getRecords,
  verifyOnline,
  type DisclosureResponse,
  type OnlineVerifyResponse,
  type RecordHistoryItem,
  type RecordProofResponse,
  type RecordSummary,
} from "@/lib/api";
import {
  cacheProofBundle,
  cacheTrustState,
  leafHashHex,
  loadCachedProofBundle,
  loadCachedTrustState,
  parseCompactCheckpointQR,
  verifyCheckpointOffline,
  verifyInclusionOffline,
  verifySelectiveDisclosureOffline,
  type DisclosureBundle,
  type OfflineCheckpoint,
} from "@/lib/crypto-offline";
import { useDeptLabel, useI18n, type Locale } from "@/lib/i18n";
import { buildVerifyQrUrl, parseVerifyQrTarget } from "@/lib/qr-link";
import { MerkleTreeViz } from "./MerkleTreeViz";
import { PrintableCertificate } from "./PrintableCertificate";
import { IssuerAuthorityCard } from "./IssuerAuthorityCard";
import { GeoEvidenceCard } from "./GeoEvidenceCard";
import { CameraQrScanner } from "./CameraQrScanner";
import { TrustAnchorBadge } from "./TrustAnchorBadge";
import { MagneticButton } from "./motion/MagneticButton";

export interface CitizenVerifierProps {
  selectedRecordId?: string | null;
  selectedDept?: string | null;
  onRecordChanged?: () => void;
}

interface OfflineProofBundle {
  record_id: string;
  dept: string;
  version: number;
  leaf_index: number;
  leaf_hash_hex: string;
  entry_json: string;
  merkle_proof: string[];
  checkpoint: OfflineCheckpoint;
  log_public_key_hex?: string;
}

interface OfflineCheckOutcome {
  ok: boolean;
  ms: number;
  mode: "bundle" | "qr";
  checkpointOk: boolean;
  inclusionOk: boolean | null;
  message: string;
  origin?: string;
  size?: number;
}

const DEPT_CHIPS: Array<{ id: string }> = [
  { id: "ALL" },
  { id: "REV-LAND" },
  { id: "RTI-REPLY" },
  { id: "MUN-CERT" },
  { id: "PWD-TENDER" },
];

const LOCAL_COPY: Record<
  Locale,
  {
    inboxTitle: string;
    inboxHint: string;
    verdictLatestDesc: string;
    verdictOldDesc: (cur: number, latest: number) => string;
    verdictRevokedDesc: string;
    verdictTamperedDesc: string;
    checkLogged: string;
    checkNotAltered: string;
    checkZeroPii: string;
    btnProofTree: string;
    btnOfflineQr: string;
    btnHidePrivate: string;
    rawJsonToggle: string;
    drawerTitle: string;
    versionChain: string;
    viewing: string;
    inspect: string;
    offlineTitle: string;
    copyProofBundle: string;
    loadCachedBundle: string;
    uploadQrPng: string;
    verifyLocalBtn: string;
    trustBoundaryNote: string;
    checkpointSigLabel: string;
    inclusionLabel: string;
    localTimeLabel: string;
    disclosureTitle: string;
    tryTamperBtn: string;
    tamperActiveWarn: string;
    resetBundleBtn: string;
    noFieldsToDisclose: string;
    showingCount: (shown: number, total: number) => string;
    emptyTitle: string;
    emptyHint: string;
    verifyingHint: string;
    errorTitle: string;
    noMatch: string;
    qrInvalidFile: string;
    qrNoCode: string;
    qrDecodedOk: string;
  }
> = {
  en: {
    inboxTitle: "Records",
    inboxHint: "Select a record to verify live",
    verdictLatestDesc:
      "This record is authentic, unaltered, and confirmed as the latest official version.",
    verdictOldDesc: (cur, latest) =>
      `You are viewing an older version (v${cur}). Newer version v${latest} exists on the public log.`,
    verdictRevokedDesc:
      "This entry is authentic, but the department has officially cancelled (revoked) it.",
    verdictTamperedDesc:
      "Cryptographic verification failed. This record may have been altered or forged.",
    checkLogged: "Recorded in Public Log",
    checkNotAltered: "Not Altered or Backdated",
    checkZeroPii: "Zero Personal Data in Public Log",
    btnProofTree: "View Proof Tree",
    btnOfflineQr: "Offline QR Check",
    btnHidePrivate: "Hide Private Fields",
    rawJsonToggle: "Raw Zero-PII Public Entry JSON",
    drawerTitle: "Proof Tree & History",
    versionChain: "Version History",
    viewing: "Viewing",
    inspect: "Inspect",
    offlineTitle: "Offline QR & Proof Verification",
    copyProofBundle: "Copy Proof Bundle",
    loadCachedBundle: "Load Cached Bundle",
    uploadQrPng: "Upload QR PNG",
    verifyLocalBtn: "Verify Locally (Zero Network)",
    trustBoundaryNote:
      "Proves inclusion against your saved checkpoint; does not prove live global consistency.",
    checkpointSigLabel: "Checkpoint Ed25519 Signature",
    inclusionLabel: "RFC 9162 Merkle Inclusion",
    localTimeLabel: "Verified locally in",
    disclosureTitle: "Hide Private Fields",
    tryTamperBtn: "Try Tampering a Field",
    tamperActiveWarn: "Field altered locally — mathematical commitment check fails immediately!",
    resetBundleBtn: "Restore Original Bundle",
    noFieldsToDisclose: "No fields available to disclose for this record.",
    showingCount: (shown, total) => `${shown} of ${total} records`,
    emptyTitle: "Select a record",
    emptyHint: "Click any record on the left to inspect its official verdict.",
    verifyingHint: "Verifying record cryptographically…",
    errorTitle: "Could not verify record",
    noMatch: "No matching records",
    qrInvalidFile: "Could not decode image file.",
    qrNoCode: "No QR code found in the uploaded PNG.",
    qrDecodedOk: "QR checkpoint decoded & verified offline.",
  },
  hi: {
    inboxTitle: "रिकॉर्ड",
    inboxHint: "तुरंत जांचने के लिए कोई भी रिकॉर्ड चुनें",
    verdictLatestDesc:
      "यह रिकॉर्ड असली, बिना छेड़छाड़ वाला और नवीनतम आधिकारिक संस्करण है।",
    verdictOldDesc: (cur, latest) =>
      `आप पुराना संस्करण (v${cur}) देख रहे हैं। सार्वजनिक लॉग पर नया संस्करण v${latest} उपलब्ध है।`,
    verdictRevokedDesc:
      "यह प्रविष्टि असली है, लेकिन विभाग ने इसे आधिकारिक रूप से रद्द कर दिया है।",
    verdictTamperedDesc:
      "क्रिप्टोग्राफ़िक जांच विफल रही। इस रिकॉर्ड के साथ छेड़छाड़ हुई हो सकती है।",
    checkLogged: "सार्वजनिक लॉग में दर्ज",
    checkNotAltered: "छेड़छाड़ या पिछली तारीख़ नहीं",
    checkZeroPii: "कोई निजी जानकारी लीक नहीं",
    btnProofTree: "प्रूफ़ ट्री देखें",
    btnOfflineQr: "ऑफ़लाइन QR जांच",
    btnHidePrivate: "निजी फ़ील्ड छिपाएं",
    rawJsonToggle: "रॉ ज़ीरो-PII पब्लिक एंट्री JSON",
    drawerTitle: "प्रूफ़ ट्री और इतिहास",
    versionChain: "संस्करण इतिहास",
    viewing: "देख रहे हैं",
    inspect: "देखें",
    offlineTitle: "ऑफ़लाइन QR और प्रूफ़ सत्यापन",
    copyProofBundle: "प्रूफ़ बंडल कॉपी करें",
    loadCachedBundle: "कैश्ड बंडल लोड करें",
    uploadQrPng: "QR PNG अपलोड करें",
    verifyLocalBtn: "स्थानीय रूप से जांचें (बिना नेटवर्क)",
    trustBoundaryNote:
      "यह आपके सहेजे गए चेकपॉइंट के विरुद्ध समावेशन साबित करता है; लाइव वैश्विक स्थिरता साबित नहीं करता।",
    checkpointSigLabel: "चेकपॉइंट Ed25519 हस्ताक्षर",
    inclusionLabel: "RFC 9162 मर्कल समावेशन",
    localTimeLabel: "स्थानीय जांच समय",
    disclosureTitle: "निजी फ़ील्ड छिपाएं",
    tryTamperBtn: "एक फ़ील्ड में छेड़छाड़ करके देखें",
    tamperActiveWarn: "फ़ील्ड स्थानीय रूप से बदला गया — गणितीय जांच तुरंत विफल हो गई!",
    resetBundleBtn: "मूल बंडल वापस लाएं",
    noFieldsToDisclose: "इस रिकॉर्ड में साझा करने योग्य फ़ील्ड उपलब्ध नहीं हैं।",
    showingCount: (shown, total) => `${total} में से ${shown} रिकॉर्ड`,
    emptyTitle: "कोई रिकॉर्ड चुनें",
    emptyHint: "आधिकारिक परिणाम देखने के लिए बाईं ओर से किसी रिकॉर्ड पर क्लिक करें।",
    verifyingHint: "रिकॉर्ड की क्रिप्टोग्राफ़िक जांच हो रही है…",
    errorTitle: "रिकॉर्ड की जांच नहीं हो सकी",
    noMatch: "कोई मेल खाने वाला रिकॉर्ड नहीं",
    qrInvalidFile: "इमेज फ़ाइल पढ़ी नहीं जा सकी।",
    qrNoCode: "अपलोड की गई PNG में कोई QR कोड नहीं मिला।",
    qrDecodedOk: "QR चेकपॉइंट डिकोड हुआ और ऑफ़लाइन सत्यापित हुआ।",
  },
  mr: {
    inboxTitle: "नोंदी",
    inboxHint: "त्वरित तपासण्यासाठी कोणतीही नोंद निवडा",
    verdictLatestDesc:
      "ही नोंद खरी, न बदललेली आणि नवीनतम अधिकृत आवृत्ती आहे.",
    verdictOldDesc: (cur, latest) =>
      `तुम्ही जुनी आवृत्ती (v${cur}) पाहत आहात. सार्वजनिक लॉगवर नवीन आवृत्ती v${latest} उपलब्ध आहे.`,
    verdictRevokedDesc:
      "ही नोंद खरी आहे, पण विभागाने ती अधिकृतपणे रद्द केली आहे.",
    verdictTamperedDesc:
      "क्रिप्टोग्राफिक पडताळणी अयशस्वी ठरली. या नोंदीत छेडछाड झालेली असू शकते.",
    checkLogged: "सार्वजनिक लॉगमध्ये नोंद",
    checkNotAltered: "बदल किंवा जुनी तारीख नाही",
    checkZeroPii: "कोणतीही वैयक्तिक माहिती उघड नाही",
    btnProofTree: "प्रूफ ट्री पहा",
    btnOfflineQr: "ऑफलाइन QR तपासणी",
    btnHidePrivate: "खाजगी माहिती लपवा",
    rawJsonToggle: "रॉ झिरो-PII पब्लिक एंट्री JSON",
    drawerTitle: "प्रूफ ट्री आणि इतिहास",
    versionChain: "आवृत्ती इतिहास",
    viewing: "पाहत आहात",
    inspect: "पहा",
    offlineTitle: "ऑफलाइन QR आणि प्रूफ पडताळणी",
    copyProofBundle: "प्रूफ बंडल कॉपी करा",
    loadCachedBundle: "कॅश केलेला बंडल लोड करा",
    uploadQrPng: "QR PNG अपलोड करा",
    verifyLocalBtn: "स्थानिक पडताळणी करा (नेटवर्कशिवाय)",
    trustBoundaryNote:
      "हे तुमच्या जतन केलेल्या चेकपॉइंटविरुद्ध समावेश सिद्ध करते; थेट जागतिक सुसंगतता सिद्ध करत नाही.",
    checkpointSigLabel: "चेकपॉइंट Ed25519 स्वाक्षरी",
    inclusionLabel: "RFC 9162 मर्कल समावेश",
    localTimeLabel: "स्थानिक तपासणी वेळ",
    disclosureTitle: "खाजगी माहिती लपवा",
    tryTamperBtn: "एका फील्डमध्ये बदल करून पहा",
    tamperActiveWarn: "फील्ड स्थानिकरित्या बदलले गेले — गणितीय पडताळणी लगेच अयशस्वी झाली!",
    resetBundleBtn: "मूळ बंडल परत आणा",
    noFieldsToDisclose: "या नोंदीत शेअर करण्यासाठी फील्ड उपलब्ध नाहीत.",
    showingCount: (shown, total) => `${total} पैकी ${shown} नोंदी`,
    emptyTitle: "नोंद निवडा",
    emptyHint: "अधिकृत निकाल पाहण्यासाठी डावीकडून कोणतीही नोंद निवडा.",
    verifyingHint: "नोंदीची क्रिप्टोग्राफिक पडताळणी सुरू आहे…",
    errorTitle: "नोंदीची पडताळणी होऊ शकली नाही",
    noMatch: "कोणत्याही जुळणाऱ्या नोंदी नाहीत",
    qrInvalidFile: "इमेज फाईल वाचता आली नाही.",
    qrNoCode: "अपलोड केलेल्या PNG मध्ये QR कोड आढळला नाही.",
    qrDecodedOk: "QR चेकपॉइंट डिकोड झाला आणि ऑफलाइन पडताळणी झाली.",
  },
};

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

function makeRecordKey(dept: string, recordId: string): string {
  return `${dept}::${recordId}`;
}

function DeptPill({ dept }: { dept: string }) {
  const label = useDeptLabel(dept);
  return <>{label}</>;
}

export function CitizenVerifier({
  selectedRecordId,
  selectedDept,
}: CitizenVerifierProps) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const c = LOCAL_COPY[locale];

  const [records, setRecords] = useState<RecordSummary[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(true);
  const [recordsError, setRecordsError] = useState<string | null>(null);

  const [activeKey, setActiveKey] = useState<string>("");
  const [activeVersion, setActiveVersion] = useState<number | null>(null);
  const [deptFilter, setDeptFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [proof, setProof] = useState<RecordProofResponse | null>(null);
  const [verifyResult, setVerifyResult] = useState<OnlineVerifyResponse | null>(null);
  const [loadingProof, setLoadingProof] = useState(false);
  const [proofError, setProofError] = useState<string | null>(null);

  // Per-record citizen holder capability tokens (in-memory only for this tab session)
  const [holderTokens, setHolderTokens] = useState<Record<string, string>>({});
  const [holderTokenInput, setHolderTokenInput] = useState("");
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  // Progressive disclosure overlays
  const [proofDrawerOpen, setProofDrawerOpen] = useState(false);
  const [rawJsonOpen, setRawJsonOpen] = useState(false);
  const [offlineModalOpen, setOfflineModalOpen] = useState(false);
  const [disclosureModalOpen, setDisclosureModalOpen] = useState(false);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Offline QR Check modal state
  const [bundleInput, setBundleInput] = useState("");
  const [offlineOutcome, setOfflineOutcome] = useState<OfflineCheckOutcome | null>(null);
  const [offlineBusy, setOfflineBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Selective Disclosure modal state
  const [revealKeys, setRevealKeys] = useState<string[]>([]);
  const [disclosureRes, setDisclosureRes] = useState<DisclosureResponse | null>(null);
  const [activeDisclosureBundle, setActiveDisclosureBundle] =
    useState<DisclosureBundle | null>(null);
  const [disclosureVerified, setDisclosureVerified] = useState<boolean | null>(null);
  const [disclosureTampered, setDisclosureTampered] = useState(false);
  const [disclosureBusy, setDisclosureBusy] = useState(false);
  const [disclosureError, setDisclosureError] = useState<string | null>(null);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = useCallback(async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(label);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === label ? null : prev));
      }, 1800);
    } catch {
      // Clipboard unavailable
    }
  }, []);

  const buildCurrentBundle = useCallback(
    (p: RecordProofResponse): OfflineProofBundle => ({
      record_id: p.record_id,
      dept: p.dept,
      version: p.version,
      leaf_index: p.leaf_index,
      leaf_hash_hex: p.leaf_hash_hex,
      entry_json: p.entry_json,
      merkle_proof: p.merkle_proof,
      checkpoint: {
        origin: p.checkpoint.origin,
        key_id: p.checkpoint.key_id,
        size: p.checkpoint.size,
        root_hex: p.checkpoint.root_hex,
        ts: p.checkpoint.ts,
        sig_hex: p.checkpoint.sig_hex,
      },
      log_public_key_hex: p.keys.log_public_key?.public_key_hex,
    }),
    []
  );

  const refreshRecords = useCallback(async () => {
    setLoadingRecords(true);
    setRecordsError(null);
    try {
      const res = await getRecords();
      setRecords(res.records);
      setActiveKey((prev) => {
        if (selectedRecordId) {
          const match = res.records.find(
            (r) =>
              r.record_id === selectedRecordId &&
              (!selectedDept || r.dept === selectedDept)
          );
          if (match) return makeRecordKey(match.dept, match.record_id);
        }
        if (
          prev &&
          res.records.some((r) => makeRecordKey(r.dept, r.record_id) === prev)
        ) {
          return prev;
        }
        if (res.records.length > 0) {
          return makeRecordKey(res.records[0].dept, res.records[0].record_id);
        }
        return "";
      });
    } catch (err) {
      setRecordsError(getFriendlyErrorMessage(err));
    } finally {
      setLoadingRecords(false);
    }
  }, [selectedDept, selectedRecordId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await getRecords();
        if (cancelled) return;
        setRecords(res.records);
        setRecordsError(null);
        setActiveKey((prev) => {
          if (selectedRecordId) {
            const match = res.records.find(
              (r) =>
                r.record_id === selectedRecordId &&
                (!selectedDept || r.dept === selectedDept)
            );
            if (match) return makeRecordKey(match.dept, match.record_id);
          }
          if (
            prev &&
            res.records.some((r) => makeRecordKey(r.dept, r.record_id) === prev)
          ) {
            return prev;
          }
          if (res.records.length > 0) {
            return makeRecordKey(res.records[0].dept, res.records[0].record_id);
          }
          return "";
        });
      } catch (err) {
        if (!cancelled) setRecordsError(getFriendlyErrorMessage(err));
      } finally {
        if (!cancelled) setLoadingRecords(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedDept, selectedRecordId]);

  const externalSelectionKey = `${selectedDept ?? ""}::${selectedRecordId ?? ""}`;
  const [lastExternalKey, setLastExternalKey] = useState(externalSelectionKey);
  if (externalSelectionKey !== lastExternalKey) {
    setLastExternalKey(externalSelectionKey);
    if (selectedRecordId && records.length > 0) {
      const match = records.find(
        (r) =>
          r.record_id === selectedRecordId &&
          (!selectedDept || r.dept === selectedDept)
      );
      if (match) {
        const nextKey = makeRecordKey(match.dept, match.record_id);
        if (nextKey !== activeKey) {
          setActiveKey(nextKey);
          setActiveVersion(null);
          setDeptFilter("ALL");
        }
      }
    }
  }

  const activeRecord = useMemo(() => {
    if (!activeKey) return null;
    return (
      records.find((r) => makeRecordKey(r.dept, r.record_id) === activeKey) ??
      null
    );
  }, [records, activeKey]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      if (deptFilter !== "ALL") {
        if (deptFilter === "PWD-TENDER") {
          if (rec.dept !== "PWD-TENDER" && rec.dept !== "TENDER-PWD") return false;
        } else if (rec.dept !== deptFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        rec.record_id.toLowerCase().includes(q) ||
        rec.dept.toLowerCase().includes(q) ||
        rec.status.toLowerCase().includes(q)
      );
    });
  }, [records, deptFilter, searchQuery]);

  const activeHolderToken = activeKey ? holderTokens[activeKey] : undefined;

  useEffect(() => {
    if (!activeRecord) return;
    let cancelled = false;
    (async () => {
      try {
        const reqVersion = activeVersion ?? undefined;
        const [proofRes, verifyRes] = await Promise.all([
          getRecordProof(activeRecord.record_id, {
            dept: activeRecord.dept,
            version: reqVersion,
            holderToken: activeHolderToken,
          }),
          verifyOnline({
            record_id: activeRecord.record_id,
            dept: activeRecord.dept,
            version: reqVersion,
            holder_token: activeHolderToken,
          }),
        ]);
        if (cancelled) return;
        setProof(proofRes);
        setVerifyResult(verifyRes);
        setProofError(null);

        const bundleJson = JSON.stringify(buildCurrentBundle(proofRes), null, 2);
        cacheProofBundle(proofRes.record_id, bundleJson);
        const keysToCache: Array<{
          entity: string;
          key_id: string;
          public_key_hex: string;
        }> = [];
        if (proofRes.keys.log_public_key) {
          keysToCache.push({
            entity: proofRes.keys.log_public_key.entity,
            key_id: proofRes.keys.log_public_key.key_id,
            public_key_hex: proofRes.keys.log_public_key.public_key_hex,
          });
        }
        if (proofRes.keys.issuer_public_key) {
          keysToCache.push({
            entity: proofRes.keys.issuer_public_key.entity,
            key_id: proofRes.keys.issuer_public_key.key_id,
            public_key_hex: proofRes.keys.issuer_public_key.public_key_hex,
          });
        }
        if (keysToCache.length > 0) {
          cacheTrustState(keysToCache, {
            origin: proofRes.checkpoint.origin,
            key_id: proofRes.checkpoint.key_id,
            size: proofRes.checkpoint.size,
            root_hex: proofRes.checkpoint.root_hex,
            ts: proofRes.checkpoint.ts,
            sig_hex: proofRes.checkpoint.sig_hex,
          });
        }
      } catch (err) {
        if (cancelled) return;
        setProofError(getFriendlyErrorMessage(err));
        setProof(null);
        setVerifyResult(null);
      } finally {
        if (!cancelled) setLoadingProof(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeRecord, activeVersion, activeHolderToken, buildCurrentBundle]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setProofDrawerOpen(false);
        setOfflineModalOpen(false);
        setDisclosureModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const versionHistory: RecordHistoryItem[] = useMemo(() => {
    const list = proof?.history ?? activeRecord?.history ?? [];
    return [...list].sort((a, b) => a.version - b.version);
  }, [proof?.history, activeRecord?.history]);

  const checks = verifyResult?.checks;

  const verdict = useMemo(() => {
    if (!verifyResult || !checks || !proof) return null;
    if (
      !checks.merkle_inclusion ||
      !checks.checkpoint_signature ||
      !checks.issuer_signature
    ) {
      return {
        tone: "crimson" as const,
        label: t("verdict.tampered"),
        detail: c.verdictTamperedDesc,
      };
    }
    if (!checks.not_revoked) {
      return {
        tone: "crimson" as const,
        label: t("verdict.revoked"),
        detail: c.verdictRevokedDesc,
      };
    }
    if (!checks.smt_is_latest_version) {
      return {
        tone: "amber" as const,
        label: t("verdict.oldVersion"),
        detail: c.verdictOldDesc(proof.version, proof.latest_version),
      };
    }
    return {
      tone: "emerald" as const,
      label: t("verdict.genuineLatest"),
      detail: c.verdictLatestDesc,
    };
  }, [verifyResult, checks, proof, t, c]);

  const handleSelectRecord = (rec: RecordSummary) => {
    const nextKey = makeRecordKey(rec.dept, rec.record_id);
    if (nextKey === activeKey && activeVersion === null) return;
    setLoadingProof(true);
    setProofError(null);
    setUnlockError(null);
    setHolderTokenInput("");
    setActiveKey(nextKey);
    setActiveVersion(null);
  };

  const handleUnlockWithToken = async (rawToken: string) => {
    if (!activeRecord) return;
    const trimmed = rawToken.trim();
    if (!trimmed) {
      setUnlockError("Paste or scan the citizen's QR holder token first.");
      return;
    }
    setUnlockBusy(true);
    setUnlockError(null);
    try {
      const reqVersion = activeVersion ?? undefined;
      const [proofRes, verifyRes] = await Promise.all([
        getRecordProof(activeRecord.record_id, {
          dept: activeRecord.dept,
          version: reqVersion,
          holderToken: trimmed,
        }),
        verifyOnline({
          record_id: activeRecord.record_id,
          dept: activeRecord.dept,
          version: reqVersion,
          holder_token: trimmed,
        }),
      ]);
      if (!proofRes.pii_unlocked) {
        setUnlockError("Invalid holder token for this record. Personal fields remain locked.");
        return;
      }
      setHolderTokens((prev) => ({
        ...prev,
        [makeRecordKey(activeRecord.dept, activeRecord.record_id)]: trimmed,
      }));
      setProof(proofRes);
      setVerifyResult(verifyRes);
      setHolderTokenInput("");
    } catch (err) {
      setUnlockError(getFriendlyErrorMessage(err));
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleDemoUnlock = async () => {
    if (!activeRecord) return;
    setUnlockBusy(true);
    setUnlockError(null);
    try {
      const res = await getDemoHolderToken(activeRecord.record_id, activeRecord.dept);
      await handleUnlockWithToken(res.holder_token);
    } catch (err) {
      setUnlockError(getFriendlyErrorMessage(err));
      setUnlockBusy(false);
    }
  };

  const handleSelectVersion = (ver: number) => {
    if (ver === (activeVersion ?? proof?.version)) return;
    setLoadingProof(true);
    setProofError(null);
    setActiveVersion(ver);
  };

  const lookupCachedLogKey = useCallback(
    (cp: OfflineCheckpoint, explicitHex?: string): string | null => {
      if (explicitHex && /^[0-9a-fA-F]{64}$/.test(explicitHex)) return explicitHex;
      const cache = loadCachedTrustState();
      return (
        cache.keys[`${cp.origin}:${cp.key_id}`] ??
        cache.keys[`LOG:${cp.origin}:${cp.key_id}`] ??
        cache.keys[cp.key_id] ??
        cache.keys[cp.origin] ??
        null
      );
    },
    []
  );

  const handleCameraScan = useCallback(
    async (decodedText: string) => {
      const target = parseVerifyQrTarget(decodedText);
      if (target.id) {
        const match = records.find((r) => r.record_id === target.id);
        if (match) {
          const k = makeRecordKey(match.dept, match.record_id);
          if (target.h) {
            setHolderTokens((prev) => ({ ...prev, [k]: target.h! }));
          }
          setLoadingProof(true);
          setProofError(null);
          setDeptFilter("ALL");
          setActiveKey(k);
          setActiveVersion(target.v);
          return;
        }
        // Record not in local list yet -> jump straight to /verify page
        const params = new URLSearchParams();
        params.set("id", target.id);
        if (target.v) params.set("v", String(target.v));
        if (target.cp) params.set("cp", target.cp);
        if (target.h) params.set("h", target.h);
        router.push(`/verify?${params.toString()}`);
        return;
      }

      if (target.cp) {
        setOfflineModalOpen(true);
        setOfflineBusy(true);
        const t0 = performance.now();
        try {
          const cp = parseCompactCheckpointQR(target.cp);
          const pubKey = lookupCachedLogKey(cp);
          if (!pubKey) {
            throw new Error(t("offline.noCachedKeys"));
          }
          const checkpointOk = await verifyCheckpointOffline(cp, pubKey);
          setOfflineOutcome({
            ok: checkpointOk,
            ms: performance.now() - t0,
            mode: "qr",
            checkpointOk,
            inclusionOk: null,
            message: checkpointOk ? c.qrDecodedOk : t("offline.resultFail"),
            origin: cp.origin,
            size: cp.size,
          });
        } catch (err) {
          setOfflineOutcome({
            ok: false,
            ms: performance.now() - t0,
            mode: "qr",
            checkpointOk: false,
            inclusionOk: null,
            message: err instanceof Error ? err.message : c.qrInvalidFile,
          });
        } finally {
          setOfflineBusy(false);
        }
      }
    },
    [c.qrDecodedOk, c.qrInvalidFile, lookupCachedLogKey, records, router, t]
  );

  const openOfflineModal = () => {
    if (proof) {
      setBundleInput(JSON.stringify(buildCurrentBundle(proof), null, 2));
    } else {
      const cached = loadCachedProofBundle();
      if (cached) setBundleInput(cached);
    }
    setOfflineOutcome(null);
    setOfflineModalOpen(true);
  };

  const handleLoadCachedBundle = () => {
    const cached = loadCachedProofBundle();
    if (!cached) {
      setOfflineOutcome({
        ok: false,
        ms: 0,
        mode: "bundle",
        checkpointOk: false,
        inclusionOk: null,
        message: t("offline.noCachedBundle"),
      });
      return;
    }
    setBundleInput(cached);
    setOfflineOutcome(null);
  };

  const handleVerifyOfflineLocal = async () => {
    setOfflineBusy(true);
    const t0 = performance.now();
    try {
      const parsed = JSON.parse(bundleInput) as Partial<OfflineProofBundle>;
      if (!parsed.checkpoint || !Array.isArray(parsed.merkle_proof)) {
        throw new Error(t("offline.resultFail"));
      }
      const cp = parsed.checkpoint;
      const pubKey = lookupCachedLogKey(cp, parsed.log_public_key_hex);
      if (!pubKey) {
        const ms = performance.now() - t0;
        setOfflineOutcome({
          ok: false,
          ms,
          mode: "bundle",
          checkpointOk: false,
          inclusionOk: false,
          message: t("offline.noCachedKeys"),
          origin: cp.origin,
          size: cp.size,
        });
        return;
      }

      const leafHex =
        typeof parsed.entry_json === "string" && parsed.entry_json.length > 0
          ? await leafHashHex(new TextEncoder().encode(parsed.entry_json))
          : parsed.leaf_hash_hex ?? "";

      const [checkpointOk, inclusionOk] = await Promise.all([
        verifyCheckpointOffline(cp, pubKey),
        verifyInclusionOffline(
          leafHex,
          Number(parsed.leaf_index),
          cp.size,
          parsed.merkle_proof,
          cp.root_hex
        ),
      ]);
      const ms = performance.now() - t0;
      const ok = checkpointOk && inclusionOk;
      setOfflineOutcome({
        ok,
        ms,
        mode: "bundle",
        checkpointOk,
        inclusionOk,
        message: ok ? t("offline.resultPass") : t("offline.resultFail"),
        origin: cp.origin,
        size: cp.size,
      });
    } catch (err) {
      const ms = performance.now() - t0;
      setOfflineOutcome({
        ok: false,
        ms,
        mode: "bundle",
        checkpointOk: false,
        inclusionOk: false,
        message: err instanceof Error ? err.message : t("offline.resultFail"),
      });
    } finally {
      setOfflineBusy(false);
    }
  };

  const handleQrImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setOfflineBusy(true);
    const t0 = performance.now();
    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error(c.qrInvalidFile));
        img.src = url;
      });
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error(c.qrInvalidFile);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const qr = jsQR(imgData.data, imgData.width, imgData.height);
      if (!qr || !qr.data) {
        throw new Error(c.qrNoCode);
      }
      const cp = parseCompactCheckpointQR(qr.data);
      const pubKey = lookupCachedLogKey(cp);
      if (!pubKey) {
        throw new Error(t("offline.noCachedKeys"));
      }
      const checkpointOk = await verifyCheckpointOffline(cp, pubKey);
      const ms = performance.now() - t0;
      setOfflineOutcome({
        ok: checkpointOk,
        ms,
        mode: "qr",
        checkpointOk,
        inclusionOk: null,
        message: checkpointOk ? c.qrDecodedOk : t("offline.resultFail"),
        origin: cp.origin,
        size: cp.size,
      });
    } catch (err) {
      const ms = performance.now() - t0;
      setOfflineOutcome({
        ok: false,
        ms,
        mode: "qr",
        checkpointOk: false,
        inclusionOk: null,
        message: err instanceof Error ? err.message : c.qrInvalidFile,
      });
    } finally {
      setOfflineBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const openDisclosureModal = () => {
    const keys = proof?.fields ? Object.keys(proof.fields) : [];
    const defaultSelected = keys.filter(
      (k) => !k.toLowerCase().includes("owner") && !k.toLowerCase().includes("name")
    );
    setRevealKeys(defaultSelected.length > 0 ? defaultSelected : keys.slice(0, 1));
    setDisclosureRes(null);
    setActiveDisclosureBundle(null);
    setDisclosureVerified(null);
    setDisclosureTampered(false);
    setDisclosureError(null);
    setDisclosureModalOpen(true);
  };

  const toggleRevealKey = (key: string) => {
    setRevealKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleCreateDisclosure = async () => {
    if (!proof) return;
    setDisclosureBusy(true);
    setDisclosureError(null);
    setDisclosureTampered(false);
    try {
      const res = await createDisclosure(proof.record_id, revealKeys, {
        dept: proof.dept,
        version: proof.version,
        holderToken: activeHolderToken,
      });
      setDisclosureRes(res);
      setActiveDisclosureBundle(res.bundle);
      const ok = await verifySelectiveDisclosureOffline(
        res.bundle,
        res.record_commit
      );
      setDisclosureVerified(ok);
    } catch (err) {
      setDisclosureError(getFriendlyErrorMessage(err));
    } finally {
      setDisclosureBusy(false);
    }
  };

  const handleTryTamperDisclosure = async () => {
    if (!disclosureRes || !activeDisclosureBundle) return;
    const keys = Object.keys(activeDisclosureBundle.revealed);
    if (keys.length === 0) return;
    const firstKey = keys[0];
    const tamperedBundle: DisclosureBundle = {
      revealed: {
        ...activeDisclosureBundle.revealed,
        [firstKey]: {
          ...activeDisclosureBundle.revealed[firstKey],
          value: `${activeDisclosureBundle.revealed[firstKey].value} [TAMPERED]`,
        },
      },
      hidden_commits: { ...activeDisclosureBundle.hidden_commits },
    };
    setActiveDisclosureBundle(tamperedBundle);
    setDisclosureTampered(true);
    const ok = await verifySelectiveDisclosureOffline(
      tamperedBundle,
      disclosureRes.record_commit
    );
    setDisclosureVerified(ok);
  };

  const handleRestoreDisclosure = async () => {
    if (!disclosureRes) return;
    setActiveDisclosureBundle(disclosureRes.bundle);
    setDisclosureTampered(false);
    const ok = await verifySelectiveDisclosureOffline(
      disclosureRes.bundle,
      disclosureRes.record_commit
    );
    setDisclosureVerified(ok);
  };

  const merkleMode: "verified" | "tamper" =
    checks && !checks.merkle_inclusion ? "tamper" : "verified";

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 gap-4 overflow-hidden bg-[#F1F2EE] p-4">
      {/* ================================================================ */}
      {/* COLUMN 1 — FLOATING WARM RECORD INBOX (w-[304px] / w-76)         */}
      {/* ================================================================ */}
      <aside className="flex h-full w-[304px] shrink-0 flex-col overflow-hidden rounded-[28px] border border-[#0B2E22]/10 bg-white shadow-[0_18px_40px_-26px_rgba(11,46,34,0.18)]">
        <div className="shrink-0 border-b border-[#0B2E22]/8 px-4 pt-4 pb-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-extrabold tracking-tight text-[#0B2E22]">
                {c.inboxTitle}
              </h2>
              <p className="text-[11px] text-[#0B2E22]/55">{c.inboxHint}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                title={t("scanner.title")}
                className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-[#0B2E22] px-3 text-[11px] font-bold text-[#E1FF04] transition hover:bg-[#144333]"
              >
                <Camera className="h-3.5 w-3.5 shrink-0" />
                <span>{t("scanner.btnScan")}</span>
              </button>
              <button
                type="button"
                onClick={() => void refreshRecords()}
                disabled={loadingRecords}
                title={t("common.refresh")}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#0B2E22]/12 bg-[#F1F2EE] text-[#0B2E22] transition hover:bg-[#0B2E22] hover:text-[#E1FF04] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingRecords ? "animate-spin" : ""}`}
                />
              </button>
            </div>
          </div>

          {/* Pill Search Bar */}
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#0B2E22]/40" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("common.search")}
              className="w-full rounded-full border border-[#0B2E22]/12 bg-[#F1F2EE] py-2 pl-9 pr-3.5 text-xs font-medium text-[#0B2E22] placeholder:text-[#0B2E22]/40 focus:border-[#0B2E22] focus:bg-white focus:outline-none"
            />
          </div>

          {/* Sliding Department Filter Chips */}
          <div className="mt-3 flex flex-wrap gap-1">
            {DEPT_CHIPS.map((chip) => {
              const active = deptFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setDeptFilter(chip.id)}
                  className={`relative cursor-pointer rounded-full px-2.5 py-1 text-[10px] font-bold transition-colors ${
                    active
                      ? "text-[#E1FF04]"
                      : "bg-[#F1F2EE] text-[#0B2E22]/70 hover:text-[#0B2E22]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="citizenDeptChip"
                      transition={{ type: "spring", stiffness: 440, damping: 32 }}
                      className="absolute inset-0 rounded-full bg-[#0B2E22]"
                    />
                  )}
                  <span className="relative z-10">
                    {chip.id === "ALL" ? (
                      t("common.allDepartments").split(" ")[0]
                    ) : (
                      <DeptPill dept={chip.id} />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tactile Record List */}
        <div className="flex-1 overflow-y-auto p-2.5">
          {recordsError ? (
            <div className="rounded-2xl border border-[#FF3B30]/30 bg-[#FF3B30]/10 p-3 text-xs text-[#B42318]">
              <p className="font-bold">{c.errorTitle}</p>
              <p className="mt-0.5">{recordsError}</p>
            </div>
          ) : loadingRecords && records.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs font-medium text-[#0B2E22]/55">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("common.loading")}
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#0B2E22]/20 bg-[#FAF9F6] px-3 py-10 text-center">
              <Database className="mx-auto h-6 w-6 text-[#0B2E22]/35" />
              <p className="mt-2 text-xs font-bold text-[#0B2E22]/60">{c.noMatch}</p>
            </div>
          ) : (
            <ul className="space-y-1.5">
              {filteredRecords.map((rec) => {
                const key = makeRecordKey(rec.dept, rec.record_id);
                const selected = key === activeKey;
                const isRevoked = rec.status === "REVOKED";
                return (
                  <li key={key}>
                    <motion.button
                      type="button"
                      whileHover={{ x: 2 }}
                      whileTap={{ scale: 0.985 }}
                      onClick={() => handleSelectRecord(rec)}
                      className={`relative w-full cursor-pointer rounded-2xl border p-3.5 text-left transition-colors ${
                        selected
                          ? "border-[#0B2E22] bg-[#0B2E22] text-white shadow-[0_14px_28px_-16px_rgba(11,46,34,0.65)]"
                          : "border-[#0B2E22]/8 bg-[#FAF9F6] text-[#0B2E22] hover:border-[#0B2E22]/20 hover:bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`truncate text-[10.5px] font-bold uppercase tracking-wide ${
                            selected ? "text-white/70" : "text-[#0B2E22]/55"
                          }`}
                        >
                          <DeptPill dept={rec.dept} />
                        </span>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            selected
                              ? isRevoked
                                ? "bg-[#FF3B30] text-white"
                                : "bg-white/12 text-[#E1FF04]"
                              : isRevoked
                                ? "bg-[#FF3B30]/12 text-[#B42318]"
                                : "bg-emerald-500/12 text-[#15803D]"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              selected
                                ? isRevoked
                                  ? "bg-white"
                                  : "bg-[#E1FF04]"
                                : isRevoked
                                  ? "bg-[#FF3B30]"
                                  : "bg-[#15803D]"
                            }`}
                          />
                          {isRevoked ? t("status.REVOKED") : t("common.active")}
                        </span>
                      </div>
                      <div
                        className={`mt-1.5 truncate font-mono text-xs font-extrabold ${
                          selected ? "text-white" : "text-[#0B2E22]"
                        }`}
                      >
                        {rec.record_id}
                      </div>
                      <div
                        className={`mt-1 font-mono text-[10px] ${
                          selected ? "text-[#14C8FF]" : "text-[#0B2E22]/45"
                        }`}
                      >
                        v{rec.latest_version} · #{rec.leaf_index}
                      </div>
                    </motion.button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="shrink-0 border-t border-[#0B2E22]/8 bg-[#FAF9F6] px-4 py-2.5 text-[11px] font-bold text-[#0B2E22]/55">
          {c.showingCount(filteredRecords.length, records.length)}
        </div>
      </aside>

      {/* ================================================================ */}
      {/* COLUMN 2 — SPACIOUS DOCUMENT STAGE (flex-1)                      */}
      {/* ================================================================ */}
      <section className="flex-1 overflow-y-auto pr-1">
        <div className="mx-auto max-w-3xl space-y-4 pb-4">
          {proofError && (
            <div className="flex items-start gap-3 rounded-[28px] border border-[#FF3B30]/35 bg-[#FFF5F5] p-5 text-sm text-[#B42318]">
              <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#FF3B30]" />
              <div>
                <p className="font-display font-extrabold">{c.errorTitle}</p>
                <p className="mt-0.5 text-xs">{proofError}</p>
              </div>
            </div>
          )}

          {!proofError && !proof && (loadingProof || loadingRecords) && (
            <div className="flex flex-col items-center justify-center gap-3 rounded-[28px] border border-[#0B2E22]/10 bg-white py-24 text-[#0B2E22]/60 shadow-[0_18px_40px_-26px_rgba(11,46,34,0.14)]">
              <Loader2 className="h-6 w-6 animate-spin text-[#0B2E22]" />
              <span className="text-sm font-semibold">{c.verifyingHint}</span>
            </div>
          )}

          {!proofError && !proof && !loadingProof && !loadingRecords && (
            <div className="flex flex-col items-center justify-center rounded-[28px] border border-dashed border-[#0B2E22]/20 bg-white py-24 text-center">
              <ShieldCheck className="h-10 w-10 text-[#0B2E22]/25" />
              <p className="mt-3 font-display text-sm font-extrabold text-[#0B2E22]">
                {c.emptyTitle}
              </p>
              <p className="mt-1 text-xs text-[#0B2E22]/55">{c.emptyHint}</p>
            </div>
          )}

          <AnimatePresence mode="wait">
            {proof && verifyResult && checks && verdict && (
              <motion.div
                key={`${proof.dept}-${proof.record_id}-v${proof.version}`}
                initial={{ opacity: 0, y: 12, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.99 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-4"
              >
                {/* 1. Deep Forest Hero Verdict Card */}
                <div className="sakshi-dot-grid-dark relative overflow-hidden rounded-[28px] border border-white/10 bg-[#0B2E22] p-6 text-white shadow-[0_26px_60px_-28px_rgba(11,46,34,0.6)]">
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute -top-16 -right-16 h-52 w-52 rounded-full blur-3xl ${
                      verdict.tone === "emerald"
                        ? "bg-[#E1FF04]/18"
                        : verdict.tone === "amber"
                          ? "bg-amber-400/20"
                          : "bg-[#FF3B30]/28"
                    }`}
                  />

                  <div className="relative z-10 flex flex-wrap items-start justify-between gap-4">
                    <div className="flex min-w-0 items-start gap-4">
                      <div
                        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl shadow-md ${
                          verdict.tone === "emerald"
                            ? "bg-[#E1FF04] text-[#0B2E22]"
                            : verdict.tone === "amber"
                              ? "bg-amber-400 text-[#0B2E22]"
                              : "bg-[#FF3B30] text-white"
                        }`}
                      >
                        {verdict.tone === "emerald" ? (
                          <ShieldCheck className="h-6 w-6" />
                        ) : verdict.tone === "amber" ? (
                          <ShieldAlert className="h-6 w-6" />
                        ) : (
                          <ShieldX className="h-6 w-6" />
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[11px] font-extrabold uppercase tracking-wide ${
                              verdict.tone === "emerald"
                                ? "bg-[#E1FF04] text-[#0B2E22]"
                                : verdict.tone === "amber"
                                  ? "bg-amber-400 text-[#0B2E22]"
                                  : "bg-[#FF3B30] text-white"
                            }`}
                          >
                            {verdict.label}
                          </span>
                          {loadingProof && (
                            <Loader2 className="h-4 w-4 animate-spin text-[#14C8FF]" />
                          )}
                          <TrustAnchorBadge
                            dark
                            origin={proof.origin}
                            publicKeyHex={proof.keys.log_public_key?.public_key_hex}
                          />
                        </div>
                        <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-white/82">
                          {verdict.detail}
                        </p>
                      </div>
                    </div>

                    {/* Version Switcher Pills */}
                    {versionHistory.length > 0 && (
                      <div className="inline-flex shrink-0 items-center rounded-full border border-white/15 bg-white/10 p-1 backdrop-blur-md">
                        {versionHistory.map((item) => {
                          const active = item.version === proof.version;
                          return (
                            <button
                              key={item.version}
                              type="button"
                              onClick={() => handleSelectVersion(item.version)}
                              className={`cursor-pointer rounded-full px-3 py-1 font-mono text-xs font-extrabold transition ${
                                active
                                  ? "bg-[#E1FF04] text-[#0B2E22]"
                                  : item.status === "REVOKED"
                                    ? "text-[#FF8A84] hover:bg-white/10"
                                    : "text-white/75 hover:text-white"
                              }`}
                            >
                              v{item.version}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* 2. Official Extract Sheet (Modern Indian DPI Credential) */}
                <div className="overflow-hidden rounded-[28px] border border-[#0B2E22]/10 bg-white shadow-[0_18px_44px_-28px_rgba(11,46,34,0.2)]">
                  <div className="flex h-1.5 w-full">
                    <div className="flex-1 bg-[#0B2E22]" />
                    <div className="w-24 bg-[#E1FF04]" />
                    <div className="w-16 bg-[#14C8FF]" />
                  </div>

                  <div className="p-6">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#0B2E22]/8 pb-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#0B2E22]/60">
                          <FileText className="h-3.5 w-3.5 text-[#0B2E22]" />
                          <DeptPill dept={proof.dept} /> · v{proof.version}
                        </div>
                        <h2 className="mt-1 break-all font-mono text-xl font-extrabold text-[#0B2E22]">
                          {proof.record_id}
                        </h2>
                      </div>
                      <span className="shrink-0 rounded-full border border-[#0B2E22]/12 bg-[#F1F2EE] px-3.5 py-1.5 font-mono text-[11px] font-bold text-[#0B2E22]/75">
                        {formatTimestamp(proof.entry.at)}
                      </span>
                    </div>

                    {proof.is_shredded ? (
                      <div className="mt-5 flex items-start gap-3.5 rounded-2xl border border-amber-300/80 bg-amber-50 p-4">
                        <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                        <div>
                          <p className="font-display text-sm font-extrabold text-amber-950">
                            {t("status.SHREDDED")} (DPDP)
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-amber-900">
                            {t("verifier.shreddedNotice")}
                          </p>
                        </div>
                      </div>
                    ) : !proof.pii_unlocked ? (
                      <div className="mt-5 space-y-3 rounded-2xl border border-[#0B2E22]/15 bg-[#FAF9F6] p-4 sm:p-5">
                        <div className="flex items-start gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0B2E22] text-[#E1FF04]">
                            <Lock className="h-5 w-5" />
                          </div>
                          <div>
                            <h3 className="font-display text-sm font-extrabold text-[#0B2E22]">
                              Citizen Privacy Lock Active — Public Proof Verified Without Exposing PII
                            </h3>
                            <p className="mt-1 text-xs leading-relaxed text-[#0B2E22]/70">
                              Zero personal data in the public log; encrypted vault fields require the citizen&apos;s QR holder token or issuing officer.
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-col gap-2 sm:flex-row">
                          <input
                            type="text"
                            value={holderTokenInput}
                            onChange={(e) => setHolderTokenInput(e.target.value)}
                            placeholder="Paste citizen QR holder token (h=…)"
                            aria-label="Citizen QR holder token"
                            className="flex-1 rounded-full border border-[#0B2E22]/15 bg-white px-4 py-2 font-mono text-xs font-semibold text-[#0B2E22] placeholder:text-[#0B2E22]/40 focus:border-[#0B2E22] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={unlockBusy || !holderTokenInput.trim()}
                            onClick={() => void handleUnlockWithToken(holderTokenInput)}
                            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#0B2E22] px-4 py-2 text-xs font-extrabold text-[#E1FF04] transition hover:bg-[#144333] disabled:opacity-50"
                          >
                            {unlockBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Lock className="h-3.5 w-3.5" />
                            )}
                            Unlock Fields
                          </button>
                        </div>

                        {proof.is_demo_seeded && (
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              disabled={unlockBusy}
                              onClick={() => void handleDemoUnlock()}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#E1FF04] px-3.5 py-1.5 text-xs font-extrabold text-[#0B2E22] transition hover:bg-[#0B2E22] hover:text-[#E1FF04] disabled:opacity-50"
                            >
                              {unlockBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <QrCode className="h-3.5 w-3.5" />
                              )}
                              Simulate Citizen Presenting QR Token (Demo)
                            </button>
                            <span className="text-[10.5px] font-medium text-[#0B2E22]/55">
                              Synthetic seeded records only
                            </span>
                          </div>
                        )}

                        {unlockError && (
                          <p className="text-xs font-bold text-[#B42318]">{unlockError}</p>
                        )}

                        {proof.field_hashes && Object.keys(proof.field_hashes).length > 0 && (
                          <div className="border-t border-[#0B2E22]/8 pt-3">
                            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#0B2E22]/55">
                              Public Salted Field Commitments ({Object.keys(proof.field_hashes).length} hashed, 0 bytes plaintext)
                            </p>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {Object.entries(proof.field_hashes).map(([k, h]) => (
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
                    ) : proof.fields && Object.keys(proof.fields).length > 0 ? (
                      <dl className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                              className="rounded-2xl border border-[#0B2E22]/8 bg-[#FAF9F6] px-4 py-3 transition-colors hover:border-[#0B2E22]/18 hover:bg-white"
                            >
                              <dt className="text-[10.5px] font-bold uppercase tracking-wider text-[#0B2E22]/52">
                                {formatFieldLabel(k)}
                              </dt>
                              <dd className="mt-0.5 break-words text-sm font-extrabold text-[#0B2E22]">
                                {v}
                              </dd>
                            </div>
                          ))}
                      </dl>
                    ) : (
                      <p className="mt-5 text-sm text-[#0B2E22]/60">{t("common.noData")}</p>
                    )}
                  </div>
                </div>

                {/* 2.5 Verified Issuing Officer & Office Stamp */}
                {proof.issuer_authority && (
                  <IssuerAuthorityCard
                    authority={proof.issuer_authority}
                    issuedAt={proof.entry.at}
                    keyIdOverride={proof.entry.kid}
                  />
                )}

                {/* 2.6 Officer-Attested Geo-Evidence (optional) */}
                {proof.geo_evidence && (
                  <GeoEvidenceCard evidence={proof.geo_evidence} />
                )}

                {/* 3. Three Calm Checkmarks Pill Strip (Zero raw hex) */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="flex items-center gap-2.5 rounded-full border border-[#0B2E22]/10 bg-white px-4 py-3 shadow-[0_8px_22px_-16px_rgba(11,46,34,0.2)]">
                    {checks.merkle_inclusion ? (
                      <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-[#15803D]" />
                    ) : (
                      <XCircle className="h-4.5 w-4.5 shrink-0 text-[#FF3B30]" />
                    )}
                    <span className="truncate text-xs font-bold text-[#0B2E22]">
                      {c.checkLogged}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 rounded-full border border-[#0B2E22]/10 bg-white px-4 py-3 shadow-[0_8px_22px_-16px_rgba(11,46,34,0.2)]">
                    {checks.merkle_inclusion && checks.checkpoint_signature ? (
                      <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-[#15803D]" />
                    ) : (
                      <XCircle className="h-4.5 w-4.5 shrink-0 text-[#FF3B30]" />
                    )}
                    <span className="truncate text-xs font-bold text-[#0B2E22]">
                      {c.checkNotAltered}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 rounded-full border border-[#0B2E22]/10 bg-white px-4 py-3 shadow-[0_8px_22px_-16px_rgba(11,46,34,0.2)]">
                    <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-[#15803D]" />
                    <span className="truncate text-xs font-bold text-[#0B2E22]">
                      {c.checkZeroPii}
                    </span>
                  </div>
                </div>

                {/* 4. Four Magnetic / Tactile Action Pills */}
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <MagneticButton
                    variant="white"
                    size="sm"
                    hideIcon
                    onClick={() => setProofDrawerOpen(true)}
                  >
                    <GitFork className="h-3.5 w-3.5 text-[#15803D]" />
                    {c.btnProofTree}
                  </MagneticButton>

                  <MagneticButton
                    variant="dark"
                    size="sm"
                    hideIcon
                    onClick={openOfflineModal}
                  >
                    <QrCode className="h-3.5 w-3.5 text-[#E1FF04]" />
                    {c.btnOfflineQr}
                  </MagneticButton>

                  <MagneticButton
                    variant="white"
                    size="sm"
                    hideIcon
                    onClick={openDisclosureModal}
                  >
                    <EyeOff className="h-3.5 w-3.5 text-[#0B2E22]" />
                    {c.btnHidePrivate}
                  </MagneticButton>

                  <MagneticButton
                    variant="lime"
                    size="sm"
                    hideIcon
                    onClick={() => setPrintModalOpen(true)}
                  >
                    <Printer className="h-3.5 w-3.5 text-[#0B2E22]" />
                    {t("cert.btnPrint")}
                  </MagneticButton>
                </div>

                {/* Subtle honest civic registry disclosure */}
                <p className="pt-1 text-center text-[11px] font-medium text-[#0B2E22]/50">
                  {t("verifyPage.footerNote")}
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>

      {/* ================================================================ */}
      {/* SLIDE-OVER DRAWER: View Proof Tree + History + Raw Entry JSON    */}
      {/* ================================================================ */}
      <AnimatePresence>
        {proofDrawerOpen && proof && (
          <motion.div
            key="proof-drawer-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 flex justify-end bg-[#0B2E22]/50 backdrop-blur-sm"
            onClick={() => setProofDrawerOpen(false)}
          >
            <motion.div
              key="proof-drawer-panel"
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", stiffness: 360, damping: 34 }}
              className="flex h-full w-full max-w-xl flex-col overflow-hidden rounded-l-[28px] border-l border-[#0B2E22]/15 bg-[#F1F2EE] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#0B2E22] px-5 py-4 text-white">
                <div>
                  <h3 className="font-display text-base font-extrabold">{c.drawerTitle}</h3>
                  <p className="font-mono text-xs text-[#14C8FF]">
                    {proof.record_id} · v{proof.version}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setProofDrawerOpen(false)}
                  aria-label={t("drawer.close")}
                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition hover:bg-[#E1FF04] hover:text-[#0B2E22]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto p-5">
                <MerkleTreeViz
                  trace={proof.trace_inclusion_path}
                  mode={merkleMode}
                  title={t("merkle.title")}
                  subtitle={`${proof.record_id} (v${proof.version}) · #${proof.leaf_index}`}
                />

                {/* Version History */}
                <div className="rounded-[28px] border border-[#0B2E22]/10 bg-white p-5">
                  <div className="flex items-center gap-2 font-display text-xs font-extrabold text-[#0B2E22]">
                    <History className="h-4 w-4 text-[#0B2E22]" />
                    {c.versionChain}
                  </div>
                  <div className="mt-3 space-y-2">
                    {versionHistory.map((item, idx) => {
                      const isCurrent = item.version === proof.version;
                      const isRev = item.status === "REVOKED";
                      return (
                        <div key={item.version} className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSelectVersion(item.version)}
                            className={`flex flex-1 cursor-pointer items-center justify-between rounded-2xl border px-3.5 py-2.5 text-left text-xs transition ${
                              isCurrent
                                ? "border-[#0B2E22] bg-[#0B2E22] text-white"
                                : "border-[#0B2E22]/10 bg-[#FAF9F6] text-[#0B2E22] hover:bg-white"
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <span
                                className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold ${
                                  isCurrent
                                    ? "bg-[#E1FF04] text-[#0B2E22]"
                                    : isRev
                                      ? "bg-[#FF3B30]/15 text-[#B42318]"
                                      : "bg-white text-[#0B2E22]"
                                }`}
                              >
                                v{item.version}
                              </span>
                              <span className="font-bold">
                                {t(`status.${item.status}`) !== `status.${item.status}`
                                  ? t(`status.${item.status}`)
                                  : item.status}
                              </span>
                            </div>
                            <span
                              className={`font-mono text-[10px] font-bold ${
                                isCurrent ? "text-[#14C8FF]" : "text-[#0B2E22]/55"
                              }`}
                            >
                              {isCurrent ? c.viewing : c.inspect}
                            </span>
                          </button>
                          {idx < versionHistory.length - 1 && (
                            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#0B2E22]/30" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Collapsible Raw Zero-PII JSON */}
                <div className="overflow-hidden rounded-[28px] border border-[#0B2E22]/10 bg-white">
                  <button
                    type="button"
                    onClick={() => setRawJsonOpen((prev) => !prev)}
                    className="flex w-full cursor-pointer items-center justify-between px-5 py-3.5 text-left text-xs font-extrabold text-[#0B2E22] hover:bg-[#FAF9F6]"
                  >
                    <span className="flex items-center gap-2">
                      <FileCode2 className="h-4 w-4 text-[#0B2E22]" />
                      {c.rawJsonToggle}
                    </span>
                    {rawJsonOpen ? (
                      <ChevronDown className="h-4 w-4 text-[#0B2E22]/50" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-[#0B2E22]/50" />
                    )}
                  </button>
                  {rawJsonOpen && (
                    <div className="border-t border-[#0B2E22]/10 bg-[#0B2E22] p-4 text-white">
                      <div className="mb-2 flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(JSON.stringify(proof.entry, null, 2), "raw-json")
                          }
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-bold hover:bg-[#E1FF04] hover:text-[#0B2E22]"
                        >
                          {copiedKey === "raw-json" ? (
                            <>
                              <Check className="h-3 w-3" />
                              {t("common.copied")}
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              {t("drawer.copyJson")}
                            </>
                          )}
                        </button>
                      </div>
                      <pre className="max-h-60 overflow-auto font-mono text-[11px] leading-relaxed text-[#14C8FF]">
                        {JSON.stringify(proof.entry, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ================================================================ */}
      {/* MODAL: True Offline QR & Proof Bundle Check                      */}
      {/* ================================================================ */}
      <AnimatePresence>
        {offlineModalOpen && (
          <motion.div
            key="offline-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2E22]/55 p-4 backdrop-blur-sm"
            onClick={() => setOfflineModalOpen(false)}
          >
            <motion.div
              key="offline-dialog"
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ type: "spring", stiffness: 360, damping: 30 }}
              className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-[28px] border border-[#0B2E22]/15 bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#0B2E22] px-5 py-4 text-white">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#E1FF04] text-[#0B2E22]">
                    <WifiOff className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <h3 className="font-display text-base font-extrabold">{c.offlineTitle}</h3>
                    <p className="text-xs text-white/70">{t("offline.subtitle")}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOfflineModalOpen(false)}
                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto bg-[#F1F2EE] p-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                  {proof && (
                    <div className="flex flex-col items-center justify-center rounded-[24px] border border-[#0B2E22]/10 bg-white p-4 sm:col-span-5">
                      <div className="rounded-2xl border border-[#0B2E22]/10 bg-white p-2">
                        <QRCodeSVG
                          value={buildVerifyQrUrl({
                            recordId: proof.record_id,
                            version: proof.version,
                            checkpointPayload: proof.checkpoint.qr_payload,
                            holderToken: activeHolderToken,
                          })}
                          size={150}
                          level="L"
                          includeMargin={true}
                          bgColor="#FFFFFF"
                          fgColor="#0B2E22"
                        />
                      </div>
                      <a
                        href={buildVerifyQrUrl({
                          recordId: proof.record_id,
                          version: proof.version,
                          checkpointPayload: proof.checkpoint.qr_payload,
                          holderToken: activeHolderToken,
                        })}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#0B2E22]/8 px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#0B2E22] hover:bg-[#0B2E22] hover:text-[#E1FF04]"
                      >
                        <ExternalLink className="h-2.5 w-2.5" />
                        Open /verify link
                      </a>
                      <p className="mt-1 font-mono text-[10px] font-bold text-[#0B2E22]/55">
                        {proof.checkpoint.compact_bytes} B · {proof.checkpoint.qr_payload.length} chars
                      </p>
                    </div>
                  )}

                  <div className={`flex flex-col justify-between gap-3 ${proof ? "sm:col-span-7" : "sm:col-span-12"}`}>
                    <div className="flex flex-wrap gap-2">
                      {proof && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              JSON.stringify(buildCurrentBundle(proof), null, 2),
                              "proof-bundle"
                            )
                          }
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#0B2E22]/15 bg-white px-3.5 py-2 text-xs font-bold text-[#0B2E22] hover:bg-[#0B2E22] hover:text-[#E1FF04]"
                        >
                          {copiedKey === "proof-bundle" ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              {t("common.copied")}
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              {c.copyProofBundle}
                            </>
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleLoadCachedBundle}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#0B2E22]/15 bg-white px-3.5 py-2 text-xs font-bold text-[#0B2E22] hover:bg-[#0B2E22] hover:text-[#E1FF04]"
                      >
                        <Database className="h-3.5 w-3.5" />
                        {c.loadCachedBundle}
                      </button>

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#0B2E22]/15 bg-white px-3.5 py-2 text-xs font-bold text-[#0B2E22] hover:bg-[#0B2E22] hover:text-[#E1FF04]"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {c.uploadQrPng}
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/*"
                        onChange={(e) => void handleQrImageUpload(e)}
                        className="hidden"
                      />
                    </div>

                    <div className="flex items-start gap-2.5 rounded-2xl border border-[#0B2E22]/12 bg-white p-3.5 text-xs text-[#0B2E22]/75">
                      <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0B2E22]" />
                      <span>{c.trustBoundaryNote}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <textarea
                    value={bundleInput}
                    onChange={(e) => setBundleInput(e.target.value)}
                    rows={6}
                    placeholder={t("offline.dropHint")}
                    className="w-full rounded-2xl border border-[#0B2E22]/12 bg-white p-3.5 font-mono text-[11px] text-[#0B2E22] focus:border-[#0B2E22] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={offlineBusy || !bundleInput.trim()}
                    onClick={() => void handleVerifyOfflineLocal()}
                    className="mt-3 flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#0B2E22] py-3 text-xs font-extrabold text-[#E1FF04] transition hover:bg-[#144333] disabled:opacity-50"
                  >
                    {offlineBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Lock className="h-4 w-4" />
                    )}
                    {c.verifyLocalBtn}
                  </button>
                </div>

                {offlineOutcome && (
                  <div
                    className={`rounded-2xl border p-4 ${
                      offlineOutcome.ok
                        ? "border-[#0B2E22]/15 bg-[#0B2E22] text-white"
                        : "border-[#FF3B30]/40 bg-[#FFF5F5] text-[#B42318]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {offlineOutcome.ok ? (
                          <CheckCircle2 className="h-5 w-5 text-[#E1FF04]" />
                        ) : (
                          <XCircle className="h-5 w-5 text-[#FF3B30]" />
                        )}
                        <span className="text-sm font-extrabold">
                          {offlineOutcome.message}
                        </span>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold ${
                          offlineOutcome.ok
                            ? "bg-[#E1FF04] text-[#0B2E22]"
                            : "bg-white text-[#B42318]"
                        }`}
                      >
                        {c.localTimeLabel} {offlineOutcome.ms.toFixed(1)} ms
                      </span>
                    </div>

                    <div className="mt-2.5 flex flex-wrap gap-2 text-xs font-bold">
                      <span
                        className={`rounded-full px-3 py-1 ${
                          offlineOutcome.ok
                            ? "bg-white/12 text-[#14C8FF]"
                            : "bg-white text-[#B42318]"
                        }`}
                      >
                        {offlineOutcome.checkpointOk ? "✓" : "✗"} {c.checkpointSigLabel}
                      </span>
                      {offlineOutcome.inclusionOk !== null && (
                        <span
                          className={`rounded-full px-3 py-1 ${
                            offlineOutcome.ok
                              ? "bg-white/12 text-[#E1FF04]"
                              : "bg-white text-[#B42318]"
                          }`}
                        >
                          {offlineOutcome.inclusionOk ? "✓" : "✗"} {c.inclusionLabel}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ================================================================ */}
      {/* MODAL: Selective Disclosure (Hide Private Fields)                */}
      {/* ================================================================ */}
      <AnimatePresence>
        {disclosureModalOpen && proof && (
          <motion.div
            key="disclosure-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2E22]/55 p-4 backdrop-blur-sm"
            onClick={() => setDisclosureModalOpen(false)}
          >
            <motion.div
              key="disclosure-dialog"
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ type: "spring", stiffness: 360, damping: 30 }}
              className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-[28px] border border-[#0B2E22]/15 bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#0B2E22] px-5 py-4 text-white">
                <div>
                  <h3 className="font-display text-base font-extrabold">{c.disclosureTitle}</h3>
                  <p className="text-xs text-white/70">{t("disclosure.subtitle")}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setDisclosureModalOpen(false)}
                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto bg-[#F1F2EE] p-5">
                {proof.is_shredded ? (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs font-medium text-amber-950">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <span>{t("disclosure.shreddedWarn")}</span>
                  </div>
                ) : !proof.pii_unlocked ? (
                  <div className="space-y-3 rounded-2xl border border-[#0B2E22]/15 bg-white p-4 text-xs text-[#0B2E22]/75">
                    <div className="flex items-center gap-2 font-extrabold text-[#0B2E22]">
                      <Lock className="h-4 w-4" />
                      Holder Token Required for Selective Disclosure
                    </div>
                    <p>
                      Zero personal data in the public log; encrypted vault fields require the citizen&apos;s QR holder token or issuing officer before generating a selective disclosure bundle.
                    </p>
                    {proof.is_demo_seeded && (
                      <button
                        type="button"
                        disabled={unlockBusy}
                        onClick={() => void handleDemoUnlock()}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#E1FF04] px-3.5 py-2 text-xs font-extrabold text-[#0B2E22] hover:bg-[#0B2E22] hover:text-[#E1FF04] disabled:opacity-50"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        Simulate Citizen Presenting QR Token (Demo)
                      </button>
                    )}
                  </div>
                ) : !proof.fields || Object.keys(proof.fields).length === 0 ? (
                  <p className="text-xs text-[#0B2E22]/60">{c.noFieldsToDisclose}</p>
                ) : (
                  <>
                    <div>
                      <p className="mb-2.5 text-xs font-extrabold text-[#0B2E22]">
                        {t("disclosure.selectFields")}
                      </p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {Object.entries(proof.fields).map(([k, v]) => {
                          const checked = revealKeys.includes(k);
                          return (
                            <label
                              key={k}
                              className={`flex cursor-pointer items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-xs transition ${
                                checked
                                  ? "border-[#0B2E22] bg-[#0B2E22] text-white"
                                  : "border-[#0B2E22]/12 bg-white text-[#0B2E22]"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleRevealKey(k)}
                                className="h-4 w-4 accent-[#E1FF04]"
                              />
                              <div className="min-w-0">
                                <div className="font-bold">{formatFieldLabel(k)}</div>
                                <div
                                  className={`truncate text-[11px] ${
                                    checked ? "text-[#14C8FF]" : "text-[#0B2E22]/50"
                                  }`}
                                >
                                  {checked ? v : t("disclosure.hiddenLabel")}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={disclosureBusy}
                      onClick={() => void handleCreateDisclosure()}
                      className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#0B2E22] py-3 text-xs font-extrabold text-[#E1FF04] transition hover:bg-[#144333] disabled:opacity-50"
                    >
                      {disclosureBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <EyeOff className="h-4 w-4" />
                      )}
                      {t("disclosure.createBtn")}
                    </button>

                    {disclosureError && (
                      <div className="rounded-2xl border border-[#FF3B30]/35 bg-[#FFF5F5] p-3 text-xs text-[#B42318]">
                        {disclosureError}
                      </div>
                    )}

                    {activeDisclosureBundle && disclosureRes && (
                      <div className="space-y-3 rounded-[24px] border border-[#0B2E22]/10 bg-white p-4">
                        <div
                          className={`flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-extrabold ${
                            disclosureVerified
                              ? "bg-[#0B2E22] text-[#E1FF04]"
                              : "bg-[#FF3B30] text-white"
                          }`}
                        >
                          {disclosureVerified ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0" />
                          ) : (
                            <XCircle className="h-4 w-4 shrink-0" />
                          )}
                          <span>
                            {disclosureVerified
                              ? t("disclosure.verified")
                              : disclosureTampered
                                ? c.tamperActiveWarn
                                : t("disclosure.failed")}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="rounded-2xl border border-[#0B2E22]/10 bg-[#FAF9F6] p-3.5">
                            <div className="text-[11px] font-extrabold text-[#15803D]">
                              {t("disclosure.revealedLabel")}
                            </div>
                            <ul className="mt-2 space-y-1.5 text-xs">
                              {Object.entries(activeDisclosureBundle.revealed).map(
                                ([k, item]) => (
                                  <li key={k}>
                                    <span className="font-semibold text-[#0B2E22]/55">
                                      {formatFieldLabel(k)}:
                                    </span>{" "}
                                    <span className="font-bold text-[#0B2E22]">
                                      {item.value}
                                    </span>
                                  </li>
                                )
                              )}
                            </ul>
                          </div>

                          <div className="rounded-2xl border border-[#0B2E22]/10 bg-[#0B2E22] p-3.5 text-white">
                            <div className="text-[11px] font-extrabold text-[#14C8FF]">
                              {t("disclosure.hiddenLabel")}
                            </div>
                            <ul className="mt-2 space-y-1.5 text-xs">
                              {Object.entries(activeDisclosureBundle.hidden_commits).map(
                                ([k, hash]) => (
                                  <li key={k} className="truncate">
                                    <span className="font-semibold text-white/60">
                                      {formatFieldLabel(k)}:
                                    </span>{" "}
                                    <code className="font-mono text-[10px] text-[#E1FF04]">
                                      {hash.slice(0, 12)}…
                                    </code>
                                  </li>
                                )
                              )}
                            </ul>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {!disclosureTampered ? (
                            <button
                              type="button"
                              onClick={() => void handleTryTamperDisclosure()}
                              disabled={
                                Object.keys(activeDisclosureBundle.revealed).length === 0
                              }
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#FF3B30]/40 bg-[#FFF5F5] px-3.5 py-1.5 text-xs font-bold text-[#FF3B30] hover:bg-[#FF3B30] hover:text-white disabled:opacity-50"
                            >
                              <AlertTriangle className="h-3.5 w-3.5" />
                              {c.tryTamperBtn}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleRestoreDisclosure()}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#0B2E22] px-3.5 py-1.5 text-xs font-bold text-[#E1FF04] hover:bg-[#144333]"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              {c.resetBundleBtn}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ================================================================ */}
      {/* MODAL: Printable A4 Certificate Extract                          */}
      {/* ================================================================ */}
      <PrintableCertificate
        open={printModalOpen}
        onClose={() => setPrintModalOpen(false)}
        proof={proof}
        verdictTone={verdict?.tone ?? "emerald"}
        holderToken={activeHolderToken}
      />

      <CameraQrScanner
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={(text) => void handleCameraScan(text)}
      />
    </div>
  );
}

export default CitizenVerifier;
