import { Router } from "express";
import bcrypt from "bcryptjs";
import { query, HttpError } from "../db.js";
import { signToken, userView, requireAuth } from "../auth.js";
import {
  passwordProblem,
  createRateLimiter,
  loginKey,
  loginLockSeconds,
  recordLoginFailure,
  clearLoginFailures,
} from "../security.js";

const router = Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// ใช้เทียบรหัสผ่านหลอกเมื่อไม่พบอีเมล เพื่อไม่ให้เดาจากเวลาตอบสนองได้ว่าอีเมลมีอยู่จริงหรือไม่
const DUMMY_HASH = bcrypt.hashSync("timing-protection-placeholder", 10);

const loginIpLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: "พยายามเข้าสู่ระบบถี่เกินไป กรุณารอสักครู่แล้วลองใหม่",
});
const registerLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: "สมัครสมาชิกถี่เกินไป กรุณารอสักครู่แล้วลองใหม่",
});

router.post("/register", registerLimiter, async (req, res) => {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const phone = String(req.body.phone || "").trim() || null;

  if (!name) throw new HttpError(400, "กรุณากรอกชื่อ-นามสกุล");
  if (name.length > 100) throw new HttpError(400, "ชื่อ-นามสกุลยาวเกิน 100 ตัวอักษร");
  if (!EMAIL_RE.test(email) || email.length > 254) throw new HttpError(400, "รูปแบบอีเมลไม่ถูกต้อง");
  const pwProblem = passwordProblem(password);
  if (pwProblem) throw new HttpError(400, pwProblem);
  if (phone && phone.length > 30) throw new HttpError(400, "เบอร์โทรศัพท์ยาวเกิน 30 ตัวอักษร");

  const exists = await query("SELECT 1 FROM users WHERE lower(email) = $1", [email]);
  if (exists.rowCount) throw new HttpError(409, "อีเมลนี้ถูกใช้สมัครแล้ว");

  const hash = await bcrypt.hash(password, 10);
  let user;
  try {
    const { rows } = await query(
      `INSERT INTO users (name, email, password_hash, role, phone)
       VALUES ($1, $2, $3, 'member', $4)
       RETURNING id, name, email, role, active, token_version, phone, line_user_id, created_at`,
      [name, email, hash, phone],
    );
    user = rows[0];
  } catch (err) {
    if (err.code === "23505") throw new HttpError(409, "อีเมลนี้ถูกใช้สมัครแล้ว");
    throw err;
  }
  res.status(201).json({ token: signToken(user), user: userView(user) });
});

router.post("/login", loginIpLimiter, async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (!email || !password) throw new HttpError(400, "กรุณากรอกอีเมลและรหัสผ่าน");
  if (email.length > 254 || password.length > 128) {
    throw new HttpError(401, "อีเมลหรือรหัสผ่านไม่ถูกต้อง");
  }

  const key = loginKey(req, email);
  const locked = loginLockSeconds(key);
  if (locked > 0) {
    res.setHeader("Retry-After", String(locked));
    throw new HttpError(429, `ลองเข้าสู่ระบบผิดหลายครั้งเกินไป กรุณาลองใหม่ในอีก ${Math.ceil(locked / 60)} นาที`);
  }

  const { rows } = await query(
    "SELECT id, name, email, role, active, token_version, phone, line_user_id, created_at, password_hash FROM users WHERE lower(email) = $1",
    [email],
  );
  const user = rows[0];
  const passwordOk = await bcrypt.compare(password, user?.password_hash || DUMMY_HASH);
  if (!user || !passwordOk) {
    const wait = recordLoginFailure(key);
    if (wait > 0) {
      res.setHeader("Retry-After", String(wait));
      throw new HttpError(429, `ลองเข้าสู่ระบบผิดหลายครั้งเกินไป กรุณาลองใหม่ในอีก ${Math.ceil(wait / 60)} นาที`);
    }
    throw new HttpError(401, "อีเมลหรือรหัสผ่านไม่ถูกต้อง");
  }
  clearLoginFailures(key);
  if (!user.active) {
    throw new HttpError(403, "บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ");
  }
  res.json({ token: signToken(user), user: userView(user) });
});

router.get("/me", requireAuth, (req, res) => {
  res.json(userView(req.user));
});

router.patch("/me", requireAuth, async (req, res) => {
  const name = String(req.body.name ?? req.user.name).trim();
  const phone = String(req.body.phone ?? req.user.phone ?? "").trim() || null;
  const lineUserId = String(req.body.lineUserId ?? req.user.line_user_id ?? "").trim() || null;
  if (!name) throw new HttpError(400, "กรุณากรอกชื่อ-นามสกุล");
  if (name.length > 100) throw new HttpError(400, "ชื่อ-นามสกุลยาวเกิน 100 ตัวอักษร");
  if (phone && phone.length > 30) throw new HttpError(400, "เบอร์โทรศัพท์ยาวเกิน 30 ตัวอักษร");
  if (lineUserId && lineUserId.length > 100) throw new HttpError(400, "LINE User ID ยาวเกิน 100 ตัวอักษร");

  const { rows } = await query(
    `UPDATE users SET name = $1, phone = $2, line_user_id = $3 WHERE id = $4
     RETURNING id, name, email, role, active, phone, line_user_id, created_at`,
    [name, phone, lineUserId, req.user.id],
  );
  res.json(userView(rows[0]));
});

export default router;
