/**
 * Frontend-pinned log trust anchors (Build-time pinned + Browser TOFU pinning).
 * Prevents a compromised backend from silently substituting Ed25519 log public keys.
 */

export type TrustAnchorStatus = "BUILD_PINNED" | "TOFU_PINNED" | "MISMATCH";

export interface TrustAnchorResult {
  status: TrustAnchorStatus;
  expectedHex?: string;
  observedHex: string;
}

const TOFU_STORAGE_KEY = "sakshi_tofu_trust_anchors_v1";

function isHex64(val: unknown): val is string {
  return typeof val === "string" && /^[0-9a-fA-F]{64}$/.test(val.trim());
}

function getBuildPinnedKeys(): Record<string, string> {
  const raw = process.env.NEXT_PUBLIC_PINNED_LOG_KEYS?.trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof k === "string" && isHex64(v)) {
        out[k.trim()] = v.trim().toLowerCase();
      }
    }
    return out;
  } catch {
    return {};
  }
}

function loadTofuPins(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(TOFU_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof k === "string" && isHex64(v)) {
        out[k.trim()] = v.trim().toLowerCase();
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveTofuPin(origin: string, publicKeyHex: string): void {
  if (typeof window === "undefined") return;
  try {
    const existing = loadTofuPins();
    existing[origin] = publicKeyHex.toLowerCase();
    window.localStorage.setItem(TOFU_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Verify a log origin's Ed25519 public key against build-time pinned anchors
 * (`NEXT_PUBLIC_PINNED_LOG_KEYS`) or local browser TOFU pinning (`localStorage`).
 */
export function verifyKeyTrustAnchor(
  origin: string,
  publicKeyHex: string
): TrustAnchorResult {
  const normalizedOrigin = origin.trim();
  const observed = publicKeyHex.trim().toLowerCase();

  // 1. Check build-time pinned keys first (strongest guarantee)
  const buildPins = getBuildPinnedKeys();
  const buildExpected = buildPins[normalizedOrigin];
  if (buildExpected) {
    if (observed === buildExpected) {
      return { status: "BUILD_PINNED", expectedHex: buildExpected, observedHex: observed };
    }
    return { status: "MISMATCH", expectedHex: buildExpected, observedHex: observed };
  }

  // 2. Fallback to browser-local Trust-On-First-Use (TOFU) pinning
  if (typeof window !== "undefined" && isHex64(observed)) {
    const tofuPins = loadTofuPins();
    const tofuExpected = tofuPins[normalizedOrigin];
    if (tofuExpected) {
      if (observed === tofuExpected) {
        return { status: "TOFU_PINNED", expectedHex: tofuExpected, observedHex: observed };
      }
      return { status: "MISMATCH", expectedHex: tofuExpected, observedHex: observed };
    }
    saveTofuPin(normalizedOrigin, observed);
    return { status: "TOFU_PINNED", expectedHex: observed, observedHex: observed };
  }

  return { status: "TOFU_PINNED", observedHex: observed };
}

export function getPinnedLogKeyForOrigin(origin: string): string | null {
  const normalizedOrigin = origin.trim();
  const buildPins = getBuildPinnedKeys();
  if (buildPins[normalizedOrigin]) return buildPins[normalizedOrigin];
  const tofuPins = loadTofuPins();
  return tofuPins[normalizedOrigin] ?? null;
}

/**
 * Check a candidate key (e.g., carried inside an untrusted offline bundle)
 * against existing BUILD_PINNED or TOFU_PINNED anchors WITHOUT creating a new pin.
 */
export function checkExistingTrustAnchor(
  origin: string,
  candidateKeyHex: string
): { status: "BUILD_PINNED" | "TOFU_PINNED" | "MISMATCH" | "UNPINNED"; expectedHex?: string } {
  const normalizedOrigin = origin.trim();
  const observed = candidateKeyHex.trim().toLowerCase();

  const buildPins = getBuildPinnedKeys();
  const buildExpected = buildPins[normalizedOrigin];
  if (buildExpected) {
    return observed === buildExpected
      ? { status: "BUILD_PINNED", expectedHex: buildExpected }
      : { status: "MISMATCH", expectedHex: buildExpected };
  }

  const tofuPins = loadTofuPins();
  const tofuExpected = tofuPins[normalizedOrigin];
  if (tofuExpected) {
    return observed === tofuExpected
      ? { status: "TOFU_PINNED", expectedHex: tofuExpected }
      : { status: "MISMATCH", expectedHex: tofuExpected };
  }

  return { status: "UNPINNED" };
}
