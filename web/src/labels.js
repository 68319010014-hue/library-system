export const ROLE_LABEL = {
  member: "ผู้ยืม",
  librarian: "บรรณารักษ์",
  admin: "ผู้ดูแลระบบ",
};

export const RES_STATUS = {
  waiting: "รอคิว",
  ready: "พร้อมรับ",
  fulfilled: "รับแล้ว",
  cancelled: "ยกเลิก",
  expired: "หมดเวลา",
};

export const CHANNEL_LABEL = {
  in_app: "ในเว็บ",
  email: "อีเมล",
  line: "LINE",
};

export function formatDateTime(value) {
  if (!value) return "-";
  return new Date(value).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" });
}

export function formatDate(value) {
  if (!value) return "-";
  const s = String(value).slice(0, 10);
  const [y, m, d] = s.split("-").map(Number);
  if (!y || !m || !d) return s;
  return new Date(y, m - 1, d).toLocaleDateString("th-TH", { dateStyle: "medium" });
}

export function baht(value) {
  return Number(value || 0).toLocaleString("th-TH", { maximumFractionDigits: 2 });
}

export function normalizeIsbn(value) {
  return String(value || "").replace(/[\s-]/g, "").toUpperCase();
}
