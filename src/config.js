import "dotenv/config";

function num(name, fallback) {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

export const config = {
  port: num("API_PORT", 4000),
  jwtSecret: process.env.JWT_SECRET || "",
  loanDays: num("LOAN_DAYS", 14),
  maxLoans: num("MAX_LOANS", 5),
  maxRenewals: num("MAX_RENEWALS", 2),
  finePerDay: num("FINE_PER_DAY", 5),
  dueSoonDays: num("DUE_SOON_DAYS", 2),
  overdueRemindDays: num("OVERDUE_REMIND_DAYS", 3),
  holdDays: num("HOLD_DAYS", 3),
  notifyIntervalMinutes: num("NOTIFY_INTERVAL_MINUTES", 15),
  smtp: {
    host: process.env.SMTP_HOST || "",
    port: Number(process.env.SMTP_PORT) || 587,
    secure: String(process.env.SMTP_SECURE).toLowerCase() === "true",
    user: process.env.SMTP_USER || "",
    pass: process.env.SMTP_PASS || "",
    from: process.env.MAIL_FROM || "Library <library@localhost>",
  },
  lineToken: process.env.LINE_CHANNEL_ACCESS_TOKEN || "",
  pdfFontPath: process.env.PDF_FONT_PATH || "",
};

if (!config.jwtSecret) {
  console.error("ตั้งค่า JWT_SECRET ในไฟล์ .env ก่อนเริ่มเซิร์ฟเวอร์");
  process.exit(1);
}
if (config.jwtSecret.length < 32 || config.jwtSecret === "change-me-to-a-long-random-string") {
  console.warn("คำเตือนความปลอดภัย: JWT_SECRET สั้นหรือเป็นค่าตัวอย่าง ควรตั้งเป็นข้อความสุ่มยาวอย่างน้อย 32 ตัวอักษร");
}
