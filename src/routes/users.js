import { Router } from "express";
import bcrypt from "bcryptjs";
import { query, tx, HttpError } from "../db.js";
import { requireAuth, requireRole, userView, ROLES } from "../auth.js";
import { passwordProblem } from "../security.js";

const router = Router();
router.use(requireAuth, requireRole("admin"));

router.get("/", async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 100);
  const params = [];
  let where = "";
  if (q) {
    params.push(`%${q}%`);
    where = `WHERE u.name ILIKE $1 OR u.email ILIKE $1`;
  }
  const { rows } = await query(
    `SELECT u.id, u.name, u.email, u.role, u.active, u.phone, u.line_user_id, u.created_at,
            (SELECT count(*)::int FROM loans l WHERE l.user_id = u.id AND l.returned_at IS NULL) AS active_loans,
            (SELECT count(*)::int FROM fines f WHERE f.user_id = u.id AND f.status = 'unpaid') AS unpaid_fines
       FROM users u ${where}
      ORDER BY u.id ASC`,
    params,
  );
  res.json(
    rows.map((u) => ({
      ...userView(u),
      activeLoans: u.active_loans,
      unpaidFines: u.unpaid_fines,
    })),
  );
});

router.post("/", async (req, res) => {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const role = String(req.body.role || "member");
  if (!name) throw new HttpError(400, "กรุณากรอกชื่อ-นามสกุล");
  if (name.length > 100) throw new HttpError(400, "ชื่อ-นามสกุลยาวเกิน 100 ตัวอักษร");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new HttpError(400, "รูปแบบอีเมลไม่ถูกต้อง");
  const pwProblem = passwordProblem(password);
  if (pwProblem) throw new HttpError(400, pwProblem);
  if (!ROLES.includes(role)) throw new HttpError(400, "สิทธิ์ไม่ถูกต้อง");

  const exists = await query("SELECT 1 FROM users WHERE lower(email) = $1", [email]);
  if (exists.rowCount) throw new HttpError(409, "อีเมลนี้ถูกใช้แล้ว");

  const hash = await bcrypt.hash(password, 10);
  let user;
  try {
    const { rows } = await query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, email, role, active, phone, line_user_id, created_at`,
      [name, email, hash, role],
    );
    user = rows[0];
  } catch (err) {
    if (err.code === "23505") throw new HttpError(409, "อีเมลนี้ถูกใช้แล้ว");
    throw err;
  }
  res.status(201).json(userView(user));
});

router.patch("/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new HttpError(400, "รหัสผู้ใช้ไม่ถูกต้อง");
  const { role, name, phone, active } = req.body;

  if (role !== undefined && !ROLES.includes(role)) throw new HttpError(400, "สิทธิ์ไม่ถูกต้อง");
  if (active !== undefined && typeof active !== "boolean") {
    throw new HttpError(400, "ค่าสถานะบัญชีไม่ถูกต้อง");
  }

  const updated = await tx(async (client) => {
    const current = (await client.query("SELECT * FROM users WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!current) throw new HttpError(404, "ไม่พบผู้ใช้");

    if (role !== undefined && role !== current.role && id === req.user.id) {
      throw new HttpError(409, "ไม่สามารถเปลี่ยนสิทธิ์ของตัวเองได้");
    }
    if (active === false && id === req.user.id) {
      throw new HttpError(409, "ไม่สามารถระงับบัญชีของตัวเองได้");
    }

    const newRole = role !== undefined ? role : current.role;
    const newActive = active !== undefined ? active : current.active;

    // ต้องเหลือผู้ดูแลระบบที่ใช้งานได้อย่างน้อย 1 คนเสมอ
    if (current.role === "admin" && current.active && (newRole !== "admin" || !newActive)) {
      const admins = await client.query(
        "SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND active LIMIT 1",
      );
      if (admins.rows[0].n <= 1) throw new HttpError(409, "ต้องมีผู้ดูแลระบบที่ใช้งานได้อย่างน้อย 1 คน");
    }

    const newName = name !== undefined ? String(name).trim() : current.name;
    if (!newName) throw new HttpError(400, "กรุณากรอกชื่อ-นามสกุล");
    if (newName.length > 100) throw new HttpError(400, "ชื่อ-นามสกุลยาวเกิน 100 ตัวอักษร");
    const newPhone = phone !== undefined ? String(phone).trim() || null : current.phone;
    if (newPhone && newPhone.length > 30) throw new HttpError(400, "เบอร์โทรศัพท์ยาวเกิน 30 ตัวอักษร");

    const { rows } = await client.query(
      `UPDATE users SET name = $1, phone = $2, role = $3, active = $4 WHERE id = $5
       RETURNING id, name, email, role, active, phone, line_user_id, created_at`,
      [newName, newPhone, newRole, newActive, id],
    );
    return rows[0];
  });

  res.json(userView(updated));
});

// ผู้ดูแลระบบตั้งรหัสผ่านใหม่ให้ผู้ใช้ (ไม่ต้องรู้รหัสเดิม)
router.post("/:id/reset-password", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new HttpError(400, "รหัสผู้ใช้ไม่ถูกต้อง");
  const password = String(req.body.password || "");
  const pwProblem = passwordProblem(password);
  if (pwProblem) throw new HttpError(400, pwProblem);

  const hash = await bcrypt.hash(password, 10);
  // เพิ่ม token_version เพื่อให้ token เดิมของผู้ใช้นี้ใช้งานไม่ได้ทันที
  const result = await query(
    "UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2",
    [hash, id],
  );
  if (!result.rowCount) throw new HttpError(404, "ไม่พบผู้ใช้");
  res.json({ ok: true });
});

export default router;
