import jwt from "jsonwebtoken";
import { config } from "./config.js";
import { query } from "./db.js";

export const ROLES = ["member", "librarian", "admin"];

export function signToken(user) {
  return jwt.sign({ sub: user.id, tv: user.token_version || 0 }, config.jwtSecret, { expiresIn: "7d" });
}

export function userView(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    active: u.active !== false,
    phone: u.phone || "",
    lineUserId: u.line_user_id || "",
    createdAt: u.created_at,
  };
}

export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "กรุณาเข้าสู่ระบบ" });
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    return res.status(401).json({ error: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่" });
  }
  // ให้ error จากฐานข้อมูลไหลไปยังตัวจัดการ error (ไม่ใช่ตีความเป็นเซสชันหมดอายุ)
  const { rows } = await query(
    "SELECT id, name, email, role, active, token_version, phone, line_user_id, created_at FROM users WHERE id = $1",
    [payload.sub],
  );
  if (!rows.length) return res.status(401).json({ error: "ไม่พบบัญชีผู้ใช้" });
  if (!rows[0].active) {
    return res.status(401).json({ error: "บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ" });
  }
  if ((payload.tv ?? 0) !== rows[0].token_version) {
    return res.status(401).json({ error: "รหัสผ่านถูกเปลี่ยน กรุณาเข้าสู่ระบบใหม่" });
  }
  req.user = rows[0];
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "กรุณาเข้าสู่ระบบ" });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: "คุณไม่มีสิทธิ์ทำรายการนี้" });
    }
    next();
  };
}

export function isStaff(user) {
  return user.role === "librarian" || user.role === "admin";
}
