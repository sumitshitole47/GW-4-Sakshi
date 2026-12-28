/**
 * Helper utilities for building clickable, phone-scannable `/verify` QR deep-links
 * and extracting raw compact checkpoint payloads from either a URL or bare base64url string.
 */

export const DEFAULT_PUBLIC_APP_URL = "https://frontend-sakshi.vercel.app";

export interface BuildVerifyQrUrlParams {
  recordId?: string | null;
  version?: number | null;
  checkpointPayload?: string | null;
  holderToken?: string | null;
}

export function getVerifyBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, "");
  }
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, "");
  }
  return DEFAULT_PUBLIC_APP_URL;
}

/**
 * Build a clickable verification URL for QR codes so any native iPhone/Android camera
 * opens `/verify` directly and auto-verifies the document (plus embeds the offline checkpoint
 * and optional per-record citizen holder capability token).
 */
export function buildVerifyQrUrl({
  recordId,
  version,
  checkpointPayload,
  holderToken,
}: BuildVerifyQrUrlParams): string {
  const baseUrl = getVerifyBaseUrl();
  const params: string[] = [];

  if (recordId && recordId.trim().length > 0) {
    params.push(`id=${encodeURIComponent(recordId.trim())}`);
  }
  if (typeof version === "number" && Number.isFinite(version) && version >= 1) {
    params.push(`v=${encodeURIComponent(String(Math.floor(version)))}`);
  }
  if (checkpointPayload && checkpointPayload.trim().length > 0) {
    params.push(`cp=${encodeURIComponent(extractCheckpointPayload(checkpointPayload))}`);
  }
  if (holderToken && holderToken.trim().length > 0) {
    params.push(`h=${encodeURIComponent(holderToken.trim())}`);
  }

  if (params.length === 0) {
    return `${baseUrl}/verify`;
  }
  return `${baseUrl}/verify?${params.join("&")}`;
}

/**
 * Extract the raw base64url compact checkpoint payload from either:
 *  - a full URL like `https://.../verify?id=...&v=1&cp=<base64url>`
 *  - a relative path like `/verify?cp=<base64url>`
 *  - a raw base64url checkpoint string
 */
export function extractCheckpointPayload(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return "";

  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("/") ||
    trimmed.includes("?cp=") ||
    trimmed.includes("&cp=")
  ) {
    try {
      const parsed = new URL(
        trimmed,
        trimmed.startsWith("http") ? undefined : DEFAULT_PUBLIC_APP_URL
      );
      const cp = parsed.searchParams.get("cp");
      if (cp && cp.trim().length > 0) {
        return cp.trim();
      }
    } catch {
      // Fall through to regex extraction for partial URLs
    }

    const match = trimmed.match(/[?&]cp=([^&#]+)/);
    if (match?.[1]) {
      try {
        return decodeURIComponent(match[1]).trim();
      } catch {
        return match[1].trim();
      }
    }
  }

  return trimmed;
}

/**
 * Parse a scanned QR string (either a `/verify?...` URL or raw checkpoint payload)
 * into structured verification query params.
 */
export function parseVerifyQrTarget(rawInput: string): {
  id: string | null;
  v: number | null;
  cp: string | null;
  h: string | null;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) return { id: null, v: null, cp: null, h: null };

  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("/") ||
    trimmed.includes("?id=") ||
    trimmed.includes("?cp=") ||
    trimmed.includes("?h=")
  ) {
    try {
      const parsed = new URL(
        trimmed,
        trimmed.startsWith("http") ? undefined : DEFAULT_PUBLIC_APP_URL
      );
      const id = parsed.searchParams.get("id");
      const vRaw = parsed.searchParams.get("v");
      const cp = parsed.searchParams.get("cp");
      const h = parsed.searchParams.get("h");
      const vParsed = vRaw ? Number(vRaw) : NaN;
      return {
        id: id && id.trim() ? id.trim() : null,
        v: Number.isInteger(vParsed) && vParsed >= 1 ? vParsed : null,
        cp: cp && cp.trim() ? cp.trim() : null,
        h: h && h.trim() ? h.trim() : null,
      };
    } catch {
      // ignore and fall back
    }
  }

  // Bare checkpoint payload (base64url)
  return {
    id: null,
    v: null,
    cp: extractCheckpointPayload(trimmed),
    h: null,
  };
}
