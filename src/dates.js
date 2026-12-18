// Helpers for date-only values (YYYY-MM-DD) in the server's local timezone.

export function toDateStr(value = new Date()) {
  if (typeof value === "string") return value.slice(0, 10);
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, "0");
  const d = String(value.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr, days) {
  const [y, m, d] = toDateStr(dateStr).split("-").map(Number);
  const dt = new Date(y, m - 1, d + days);
  return toDateStr(dt);
}

export function today() {
  return toDateStr(new Date());
}

// Whole days between two date-only strings (b - a).
export function diffDays(a, b) {
  const [ay, am, ad] = toDateStr(a).split("-").map(Number);
  const [by, bm, bd] = toDateStr(b).split("-").map(Number);
  const ms = Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad);
  return Math.round(ms / 86400000);
}
