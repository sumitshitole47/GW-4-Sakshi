import * as ed from "@noble/ed25519";
import { extractCheckpointPayload } from "./qr-link";

export interface OfflineCheckpoint {
  origin: string;
  key_id: string;
  size: number;
  root_hex: string;
  ts: number;
  sig_hex: string;
}

export interface DisclosureBundle {
  revealed: Record<string, { value: string; salt: string }>;
  hidden_commits: Record<string, string>;
}

export type GossipVerdictStatus =
  | "DIFFERENT_ORIGIN"
  | "BAD_SIGNATURE"
  | "OK"
  | "FORK"
  | "NEED_PROOF";

export interface GossipResult {
  status: GossipVerdictStatus;
  explanation: string;
}

export interface CachedTrustState {
  keys: Record<string, string>;
  latestCheckpoint: OfflineCheckpoint | null;
  cachedAt: number;
}

const TRUST_CACHE_KEY = "sakshi_trust_cache_v1";
const PROOF_BUNDLE_CACHE_KEY = "sakshi_last_proof_bundle_v1";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("ascii", { fatal: true });

// ---------------------------------------------------------------------------
// Hex & Byte Utilities
// ---------------------------------------------------------------------------
function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  if (typeof hex !== "string" || hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) {
    throw new Error("Invalid hex string");
  }
  const buf = new ArrayBuffer(hex.length / 2);
  const out = new Uint8Array(buf);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function isHash32Hex(val: unknown): val is string {
  return typeof val === "string" && /^[0-9a-fA-F]{64}$/.test(val);
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0;
  for (const a of arrays) total += a.length;
  const buf = new ArrayBuffer(total);
  const out = new Uint8Array(buf);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function isAsciiSafe(value: string, maxLen: number): boolean {
  if (typeof value !== "string" || value.length === 0 || value.length > maxLen) {
    return false;
  }
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 0 || code === 10 || code === 13 || code > 127) {
      return false;
    }
  }
  return true;
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const cleaned = input.trim();
  if (!cleaned) {
    throw new Error("Empty QR checkpoint string");
  }
  if (!/^[A-Za-z0-9\-_]+=*$/.test(cleaned)) {
    throw new Error("Invalid base64url QR checkpoint string");
  }
  const std = cleaned.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (std.length % 4)) % 4;
  const padded = std + "=".repeat(padLen);

  let binary: string;
  if (typeof atob === "function") {
    binary = atob(padded);
  } else {
    binary = Buffer.from(padded, "base64").toString("binary");
  }

  const buf = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  let b64: string;
  if (typeof btoa === "function") {
    b64 = btoa(binary);
  } else {
    b64 = Buffer.from(bytes).toString("base64");
  }
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ---------------------------------------------------------------------------
// SHA-256 & RFC 9162 Merkle Verification
// ---------------------------------------------------------------------------
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy);
  return bytesToHex(new Uint8Array(digest));
}

export async function leafHashHex(entryBytes: Uint8Array): Promise<string> {
  const prefixed = concatBytes(new Uint8Array([0x00]), entryBytes);
  return sha256Hex(prefixed);
}

export async function nodeHashHex(leftHex: string, rightHex: string): Promise<string> {
  if (!isHash32Hex(leftHex) || !isHash32Hex(rightHex)) {
    throw new Error("Node hashes must be 32-byte hex strings");
  }
  const prefixed = concatBytes(
    new Uint8Array([0x01]),
    hexToBytes(leftHex),
    hexToBytes(rightHex)
  );
  return sha256Hex(prefixed);
}

/**
 * RFC 9162 section 2.1.3.2 Merkle inclusion proof verification.
 * Byte-for-byte compatible with backend/core/merkle.py verify_inclusion().
 */
export async function verifyInclusionOffline(
  leafHex: string,
  index: number,
  size: number,
  proofHexList: string[],
  rootHex: string
): Promise<boolean> {
  if (
    !Number.isInteger(index) ||
    !Number.isInteger(size) ||
    size <= 0 ||
    index < 0 ||
    index >= size
  ) {
    return false;
  }
  if (!isHash32Hex(leafHex) || !isHash32Hex(rootHex)) {
    return false;
  }
  if (!Array.isArray(proofHexList) || proofHexList.some((p) => !isHash32Hex(p))) {
    return false;
  }

  let fn = index;
  let sn = size - 1;
  let r = leafHex.toLowerCase();
  const targetRoot = rootHex.toLowerCase();

  for (const pHex of proofHexList) {
    if (sn === 0) return false;
    const p = pHex.toLowerCase();
    if ((fn & 1) !== 0 || fn === sn) {
      r = await nodeHashHex(p, r);
      if ((fn & 1) === 0) {
        while ((fn & 1) === 0 && fn !== 0) {
          fn = Math.floor(fn / 2);
          sn = Math.floor(sn / 2);
        }
      }
    } else {
      r = await nodeHashHex(r, p);
    }
    fn = Math.floor(fn / 2);
    sn = Math.floor(sn / 2);
  }

  return sn === 0 && r === targetRoot;
}

// ---------------------------------------------------------------------------
// Compact Checkpoint Binary Codec & Ed25519 Verification
// Layout: 8B BE size | 8B BE ts | 2B BE origin_len | 2B BE kid_len |
//         32B root | 64B sig | ASCII origin | ASCII key_id
// ---------------------------------------------------------------------------
export function parseCompactCheckpointQR(base64UrlPayload: string): OfflineCheckpoint {
  const extracted = extractCheckpointPayload(base64UrlPayload);
  const data = base64UrlToBytes(extracted);
  if (data.length < 116) {
    throw new Error("Compact checkpoint payload too short (expected >= 116 bytes)");
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const sizeBig = view.getBigUint64(0, false);
  const tsBig = view.getBigUint64(8, false);
  const originLen = view.getUint16(16, false);
  const kidLen = view.getUint16(18, false);
  const expectedLen = 116 + originLen + kidLen;

  if (data.length !== expectedLen) {
    throw new Error(
      `Compact checkpoint length mismatch: got ${data.length}, expected ${expectedLen}`
    );
  }

  const rootHex = bytesToHex(data.subarray(20, 52));
  const sigHex = bytesToHex(data.subarray(52, 116));

  let origin: string;
  let keyId: string;
  try {
    origin = textDecoder.decode(data.subarray(116, 116 + originLen));
    keyId = textDecoder.decode(data.subarray(116 + originLen, expectedLen));
  } catch {
    throw new Error("Malformed ASCII origin/key_id in compact checkpoint");
  }

  if (!isAsciiSafe(origin, 128) || !isAsciiSafe(keyId, 64)) {
    throw new Error("Invalid origin or key_id characters in compact checkpoint");
  }

  return {
    origin,
    key_id: keyId,
    size: Number(sizeBig),
    root_hex: rootHex,
    ts: Number(tsBig),
    sig_hex: sigHex,
  };
}

export function encodeCompactCheckpointQR(cp: OfflineCheckpoint): string {
  if (!isAsciiSafe(cp.origin, 128)) {
    throw new Error("origin must be pure ASCII up to 128 chars");
  }
  if (!isAsciiSafe(cp.key_id, 64)) {
    throw new Error("key_id must be pure ASCII up to 64 chars");
  }
  if (!Number.isInteger(cp.size) || cp.size < 0) {
    throw new Error("size must be a non-negative integer");
  }
  if (!Number.isInteger(cp.ts) || cp.ts < 0) {
    throw new Error("ts must be a non-negative integer");
  }
  if (!isHash32Hex(cp.root_hex)) {
    throw new Error("root_hex must be exactly 32 bytes (64 hex chars)");
  }
  if (typeof cp.sig_hex !== "string" || !/^[0-9a-fA-F]{128}$/.test(cp.sig_hex)) {
    throw new Error("sig_hex must be exactly 64 bytes (128 hex chars)");
  }

  const originBytes = textEncoder.encode(cp.origin);
  const kidBytes = textEncoder.encode(cp.key_id);
  const headerBuf = new ArrayBuffer(20);
  const view = new DataView(headerBuf);
  view.setBigUint64(0, BigInt(cp.size), false);
  view.setBigUint64(8, BigInt(cp.ts), false);
  view.setUint16(16, originBytes.length, false);
  view.setUint16(18, kidBytes.length, false);

  const payload = concatBytes(
    new Uint8Array(headerBuf),
    hexToBytes(cp.root_hex),
    hexToBytes(cp.sig_hex),
    originBytes,
    kidBytes
  );
  return bytesToBase64Url(payload);
}

export function checkpointBodyBytes(cp: OfflineCheckpoint): Uint8Array {
  return textEncoder.encode(
    `sakshi/v1\n${cp.origin}\n${cp.key_id}\n${cp.size}\n${cp.root_hex.toLowerCase()}\n${cp.ts}\n`
  );
}

export async function verifyCheckpointOffline(
  cp: OfflineCheckpoint,
  publicKeyHex: string
): Promise<boolean> {
  try {
    if (!isHash32Hex(publicKeyHex)) return false;
    if (!isHash32Hex(cp.root_hex)) return false;
    if (typeof cp.sig_hex !== "string" || !/^[0-9a-fA-F]{128}$/.test(cp.sig_hex)) {
      return false;
    }
    const sig = hexToBytes(cp.sig_hex);
    const msg = checkpointBodyBytes(cp);
    const pub = hexToBytes(publicKeyHex);
    return await ed.verifyAsync(sig, msg, pub);
  } catch {
    return false;
  }
}

function lookupPublicKey(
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

export async function gossipCompareOffline(
  cpA: OfflineCheckpoint,
  cpB: OfflineCheckpoint,
  keyMap: Record<string, string>
): Promise<GossipResult> {
  if (cpA.origin !== cpB.origin) {
    return {
      status: "DIFFERENT_ORIGIN",
      explanation: `Cannot compare checkpoints from different logs: '${cpA.origin}' vs '${cpB.origin}'`,
    };
  }

  const pubA = lookupPublicKey(cpA, keyMap);
  const pubB = lookupPublicKey(cpB, keyMap);
  if (!pubA || !pubB) {
    return {
      status: "BAD_SIGNATURE",
      explanation:
        "Missing cached Ed25519 log public key for offline signature verification.",
    };
  }

  const [okA, okB] = await Promise.all([
    verifyCheckpointOffline(cpA, pubA),
    verifyCheckpointOffline(cpB, pubB),
  ]);
  if (!okA || !okB) {
    return {
      status: "BAD_SIGNATURE",
      explanation: "At least one checkpoint failed Ed25519 signature verification",
    };
  }

  if (cpA.size === cpB.size) {
    if (cpA.root_hex.toLowerCase() === cpB.root_hex.toLowerCase()) {
      return {
        status: "OK",
        explanation:
          "Identical signed checkpoints — both citizens saw the exact same log",
      };
    }
    return {
      status: "FORK",
      explanation:
        "SPLIT-VIEW EQUIVOCATION PROVEN: Two validly signed checkpoints of the exact same size have different Merkle roots!",
    };
  }

  const small = cpA.size < cpB.size ? cpA : cpB;
  const big = cpA.size < cpB.size ? cpB : cpA;
  return {
    status: "NEED_PROOF",
    explanation: `Tree sizes differ (${small.size} vs ${big.size}); an RFC 6962 consistency proof is needed to verify history was not rewritten`,
  };
}

// ---------------------------------------------------------------------------
// Canonical JSON & Per-Field Salted Selective Disclosure
// Matches backend/core/records.py byte-for-byte
// ---------------------------------------------------------------------------
export function canonicalJson(obj: unknown): string {
  if (obj === null || obj === undefined) {
    return "null";
  }
  if (typeof obj === "boolean" || typeof obj === "number") {
    return JSON.stringify(obj);
  }
  if (typeof obj === "string") {
    return JSON.stringify(obj);
  }
  if (Array.isArray(obj)) {
    return `[${obj.map((item) => canonicalJson(item)).join(",")}]`;
  }
  if (typeof obj === "object") {
    const record = obj as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return `{${keys
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(obj);
}

export async function computeFieldCommitHex(
  key: string,
  value: string,
  saltHex: string
): Promise<string> {
  const prefix = textEncoder.encode(`sakshi-field/v1:${key}:${value}:`);
  const saltBytes = hexToBytes(saltHex);
  return sha256Hex(concatBytes(prefix, saltBytes));
}

export async function verifySelectiveDisclosureOffline(
  bundle: DisclosureBundle,
  expectedRecordCommit: string
): Promise<boolean> {
  try {
    if (!bundle || typeof bundle !== "object") return false;
    const revealed = bundle.revealed;
    const hiddenCommits = bundle.hidden_commits;
    if (!revealed || !hiddenCommits || !isHash32Hex(expectedRecordCommit)) {
      return false;
    }

    const revealedKeys = Object.keys(revealed);
    const hiddenKeys = Object.keys(hiddenCommits);
    const hiddenSet = new Set(hiddenKeys);
    for (const k of revealedKeys) {
      if (hiddenSet.has(k)) return false;
    }

    const allCommits: Record<string, string> = {};
    for (const k of hiddenKeys) {
      if (!isHash32Hex(hiddenCommits[k])) return false;
      allCommits[k] = hiddenCommits[k].toLowerCase();
    }
    for (const k of revealedKeys) {
      const item = revealed[k];
      if (!item || typeof item.salt !== "string") return false;
      allCommits[k] = await computeFieldCommitHex(k, String(item.value), item.salt);
    }

    const payload = concatBytes(
      textEncoder.encode("sakshi-record/v1:"),
      textEncoder.encode(canonicalJson(allCommits))
    );
    const recomputed = await sha256Hex(payload);
    return recomputed === expectedRecordCommit.toLowerCase();
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Offline localStorage Trust & Proof Bundle Caching
// ---------------------------------------------------------------------------
function hasLocalStorage(): boolean {
  try {
    return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
  } catch {
    return false;
  }
}

export function cacheTrustState(
  keys: Array<{ entity: string; key_id: string; public_key_hex: string }>,
  latestCheckpoint?: OfflineCheckpoint | null
): void {
  if (!hasLocalStorage()) return;
  try {
    const existing = loadCachedTrustState();
    const mergedKeys: Record<string, string> = { ...existing.keys };
    for (const k of keys) {
      if (!k.public_key_hex) continue;
      mergedKeys[`${k.entity}:${k.key_id}`] = k.public_key_hex;
      if (k.entity.startsWith("LOG:")) {
        const origin = k.entity.slice(4);
        mergedKeys[`${origin}:${k.key_id}`] = k.public_key_hex;
      }
      mergedKeys[k.key_id] = k.public_key_hex;
    }
    const state: CachedTrustState = {
      keys: mergedKeys,
      latestCheckpoint:
        latestCheckpoint !== undefined ? latestCheckpoint : existing.latestCheckpoint,
      cachedAt: Date.now(),
    };
    window.localStorage.setItem(TRUST_CACHE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCachedTrustState(): CachedTrustState {
  if (!hasLocalStorage()) {
    return { keys: {}, latestCheckpoint: null, cachedAt: 0 };
  }
  try {
    const raw = window.localStorage.getItem(TRUST_CACHE_KEY);
    if (!raw) return { keys: {}, latestCheckpoint: null, cachedAt: 0 };
    const parsed = JSON.parse(raw) as Partial<CachedTrustState>;
    return {
      keys: parsed.keys && typeof parsed.keys === "object" ? parsed.keys : {},
      latestCheckpoint: parsed.latestCheckpoint ?? null,
      cachedAt: typeof parsed.cachedAt === "number" ? parsed.cachedAt : 0,
    };
  } catch {
    return { keys: {}, latestCheckpoint: null, cachedAt: 0 };
  }
}

interface StoredProofBundle {
  recordId: string;
  bundleJson: string;
  cachedAt: number;
}

export function cacheProofBundle(recordId: string, bundleJson: string): void {
  if (!hasLocalStorage()) return;
  try {
    const entry: StoredProofBundle = {
      recordId,
      bundleJson,
      cachedAt: Date.now(),
    };
    window.localStorage.setItem(PROOF_BUNDLE_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCachedProofBundle(recordId?: string): string | null {
  if (!hasLocalStorage()) return null;
  try {
    const raw = window.localStorage.getItem(PROOF_BUNDLE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredProofBundle>;
    if (typeof parsed.bundleJson !== "string") return null;
    if (recordId && parsed.recordId !== recordId) return null;
    return parsed.bundleJson;
  } catch {
    return null;
  }
}
