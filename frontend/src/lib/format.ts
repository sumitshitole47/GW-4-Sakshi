export function formatFieldLabel(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function truncateHex(
  hex: string | null | undefined,
  head = 12,
  tail = 10
): string {
  if (!hex) return "—";
  if (hex.length <= head + tail + 3) return hex;
  return `${hex.slice(0, head)}…${hex.slice(-tail)}`;
}

export function formatIstTimestamp(
  ts: number | Date | null | undefined,
  withSeconds = false
): string {
  if (!ts) return "—";
  const date = ts instanceof Date ? ts : new Date(ts < 1e12 ? ts * 1000 : ts);
  return `${date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(withSeconds ? { second: "2-digit" } : {}),
    hour12: true,
  })} IST`;
}
