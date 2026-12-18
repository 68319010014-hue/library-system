import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { config } from "./src/config.js";
import { ensureSchema, HttpError } from "./src/db.js";
import { runNotificationWorker } from "./src/services.js";
import { securityHeaders, apiNoStore, createRateLimiter } from "./src/security.js";
import authRoutes from "./src/routes/auth.js";
import usersRoutes from "./src/routes/users.js";
import booksRoutes, { coverUploadHandler } from "./src/routes/books.js";
import loansRoutes from "./src/routes/circulation.js";
import finesRoutes from "./src/routes/fines.js";
import reservationsRoutes from "./src/routes/reservations.js";
import notificationsRoutes from "./src/routes/notifications.js";
import reportsRoutes from "./src/routes/reports.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable("x-powered-by");
app.use(securityHeaders);
app.use("/api", apiNoStore);

// จำกัดอัตราการเรียก API ต่อ IP เพื่อกันการยิงถล่มหรือเดารหัสผ่าน
const apiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 600,
  message: "มีการเรียกใช้งานถี่เกินไป กรุณารอสักครู่แล้วลองใหม่",
});
const uploadLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 30,
  message: "อัปโหลดภาพถี่เกินไป กรุณารอสักครู่แล้วลองใหม่",
});
app.use("/api", apiLimiter);

// อัปโหลดภาพหน้าปกใช้ลิมิตของตัวเอง (ภาพถูกย่อฝั่งเบราว์เซอร์ก่อนส่ง)
app.post("/api/books/cover", uploadLimiter, express.json({ limit: "2mb" }), ...coverUploadHandler);
app.use(express.json({ limit: "200kb" }));

// บังคับให้คำขอที่แก้ไขข้อมูลต้องเป็น JSON และมี body object เสมอ
app.use("/api", (req, res, next) => {
  if (["POST", "PUT", "PATCH"].includes(req.method) && !req.is("application/json")) {
    return res.status(415).json({ error: "รูปแบบข้อมูลที่ส่งไม่ถูกต้อง ต้องเป็น JSON" });
  }
  if (req.body == null) req.body = {};
  next();
});

app.get("/api/health", (req, res) => res.json({ ok: true }));
app.use("/api/auth", authRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/books", booksRoutes);
app.use("/api/loans", loansRoutes);
app.use("/api/fines", finesRoutes);
app.use("/api/reservations", reservationsRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/reports", reportsRoutes);
app.use("/api", (req, res) => res.status(404).json({ error: "ไม่พบเส้นทางนี้" }));

// ไฟล์ภาพหน้าปกหนังสือ
const uploadsDir = path.join(__dirname, "uploads");
fs.mkdirSync(uploadsDir, { recursive: true });
app.use("/uploads", express.static(uploadsDir, { index: false, maxAge: "7d" }));

// Serve the built React app (web/dist) when it exists.
const webDist = path.join(__dirname, "web", "dist");
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api") && !req.path.startsWith("/uploads")) {
      return res.sendFile(path.join(webDist, "index.html"));
    }
    next();
  });
}

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "ข้อมูลที่ส่งมาไม่ใช่ JSON ที่ถูกต้อง" });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: "ข้อมูลที่ส่งมามีขนาดใหญ่เกินไป" });
  }
  console.error(err);
  res.status(500).json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" });
});

await ensureSchema();
app.listen(config.port, "127.0.0.1", () => {
  console.log(`Library API: http://127.0.0.1:${config.port}`);
});

function runWorker() {
  runNotificationWorker()
    .then((s) => {
      if (s.dueSoon || s.overdueReminded || s.expiredHolds || s.readyNotified) {
        console.log("แจ้งเตือนอัตโนมัติ:", JSON.stringify(s));
      }
    })
    .catch((err) => console.error("ตัวแจ้งเตือนทำงานผิดพลาด:", err.message));
}

setInterval(runWorker, config.notifyIntervalMinutes * 60 * 1000);
setTimeout(runWorker, 3000);
