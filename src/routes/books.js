import { Router } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { query, tx, HttpError } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
import { DDC_NUMBER_RE, isDdcCategory } from "../ddc.js";

const router = Router();
router.use(requireAuth);

const ISBN_RE = /^[0-9X]{10,13}$/;
const COVERS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "uploads", "covers");
fs.mkdirSync(COVERS_DIR, { recursive: true });
const LOCAL_COVER_RE = /^\/uploads\/covers\/[A-Za-z0-9._-]+$/;

async function removeCoverFile(url) {
  if (typeof url !== "string" || !url.startsWith("/uploads/covers/")) return;
  const base = path.basename(url);
  if (!/^[A-Za-z0-9._-]+$/.test(base) || base.startsWith("seed-")) return;
  await fs.promises.unlink(path.join(COVERS_DIR, base)).catch(() => {});
}

// POST /api/books/cover — รับภาพหน้าปกแบบ data URL แล้วบันทึกเป็นไฟล์ใน uploads/covers
export const coverUploadHandler = [
  requireAuth,
  requireRole("librarian", "admin"),
  async (req, res) => {
    const dataUrl = String(req.body?.dataUrl || "");
    if (dataUrl.length > 3_000_000) throw new HttpError(400, "ภาพมีขนาดใหญ่เกินไป");
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) throw new HttpError(400, "ไฟล์ภาพต้องเป็น JPG, PNG หรือ WebP");
    const mime = match[1];
    const buf = Buffer.from(match[2], "base64");
    if (!buf.length) throw new HttpError(400, "ไฟล์ภาพว่างเปล่า");
    if (buf.length > 1.5 * 1024 * 1024) throw new HttpError(400, "ภาพต้องมีขนาดไม่เกิน 1.5 MB");
    const ext = mime === "jpeg" ? "jpg" : mime;
    const okMagic =
      ext === "png"
        ? buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
        : ext === "jpg"
          ? buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
          : buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";
    if (!okMagic) throw new HttpError(400, "ไฟล์ภาพไม่ถูกต้อง");
    fs.mkdirSync(COVERS_DIR, { recursive: true });
    const filename = `cover-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${ext}`;
    await fs.promises.writeFile(path.join(COVERS_DIR, filename), buf);
    res.status(201).json({ url: `/uploads/covers/${filename}` });
  },
];

export function normalizeIsbn(value) {
  return String(value || "").replace(/[\s-]/g, "").toUpperCase();
}

const BOOK_SELECT = `
SELECT b.*,
  (SELECT count(*)::int FROM reservations r WHERE r.book_id = b.id AND r.status = 'ready') AS ready_holds,
  (SELECT count(*)::int FROM reservations r WHERE r.book_id = b.id AND r.status = 'waiting') AS waiting_count,
  (SELECT count(*)::int FROM loans l WHERE l.book_id = b.id AND l.returned_at IS NULL) AS active_loans
FROM books b`;

export function bookView(b) {
  const readyHolds = b.ready_holds ?? 0;
  return {
    id: b.id,
    isbn: b.isbn,
    title: b.title,
    author: b.author || "",
    category: b.category || "",
    ddc: b.ddc || "",
    callNumber: b.call_number || "",
    coverUrl: b.cover_url || "",
    description: b.description || "",
    shelf: b.shelf || "",
    totalCopies: b.total_copies,
    availableCopies: b.available_copies,
    activeLoans: b.active_loans ?? 0,
    readyHolds,
    waitingCount: b.waiting_count ?? 0,
    freeToBorrow: Math.max(0, b.available_copies - readyHolds),
  };
}

async function getBook(id) {
  const { rows } = await query(`${BOOK_SELECT} WHERE b.id = $1`, [id]);
  return rows[0] ? bookView(rows[0]) : null;
}

function parseBookInput(body, { partial = false } = {}) {
  const out = {};
  if (!partial || body.isbn !== undefined) {
    out.isbn = normalizeIsbn(body.isbn);
    if (!ISBN_RE.test(out.isbn)) {
      throw new HttpError(400, "ISBN ต้องเป็นตัวเลข 10 หรือ 13 หลัก (มีขีดกลางได้)");
    }
  }
  if (!partial || body.title !== undefined) {
    out.title = String(body.title || "").trim();
    if (!out.title) throw new HttpError(400, "กรุณากรอกชื่อหนังสือ");
    if (out.title.length > 300) throw new HttpError(400, "ชื่อหนังสือยาวเกิน 300 ตัวอักษร");
  }
  if (!partial || body.author !== undefined) {
    out.author = String(body.author || "").trim() || null;
    if (out.author && out.author.length > 200) throw new HttpError(400, "ชื่อผู้แต่งยาวเกิน 200 ตัวอักษร");
  }
  if (!partial || body.category !== undefined) {
    const category = String(body.category || "").trim();
    if (category && !isDdcCategory(category)) {
      throw new HttpError(400, "หมวดหมู่ต้องเป็น 10 หมวดหมู่หลัก (000–900) ตามระบบทศนิยมดิวอี้");
    }
    out.category = category || null;
  }
  if (!partial || body.ddc !== undefined) {
    const ddc = String(body.ddc || "").trim();
    if (ddc && !DDC_NUMBER_RE.test(ddc)) {
      throw new HttpError(400, "เลขหมู่ต้องเป็นตัวเลข 3 หลัก (000–999) และมีจุดทศนิยมต่อท้ายได้ เช่น 895.913");
    }
    out.ddc = ddc || null;
  }
  if (!partial || body.callNumber !== undefined) {
    const callNumber = String(body.callNumber || "").trim();
    if (callNumber.length > 60) throw new HttpError(400, "เลขเรียกหนังสือยาวเกิน 60 ตัวอักษร");
    out.callNumber = callNumber || null;
  }
  if (!partial || body.coverUrl !== undefined) {
    const coverUrl = String(body.coverUrl || "").trim();
    if (coverUrl) {
      const isRemote = /^https?:\/\/\S+$/i.test(coverUrl);
      if (!isRemote && !LOCAL_COVER_RE.test(coverUrl)) {
        throw new HttpError(400, "ลิงก์ภาพหน้าปกไม่ถูกต้อง ต้องขึ้นต้นด้วย http(s):// หรือเป็นภาพที่อัปโหลดในระบบ");
      }
      if (coverUrl.length > 1000) throw new HttpError(400, "ลิงก์ภาพหน้าปกยาวเกินไป");
    }
    out.coverUrl = coverUrl || null;
  }
  if (!partial || body.description !== undefined) {
    const description = String(body.description || "").trim();
    if (description.length > 3000) throw new HttpError(400, "คำอธิบายหนังสือยาวเกิน 3000 ตัวอักษร");
    out.description = description || null;
  }
  if (!partial || body.shelf !== undefined) {
    out.shelf = String(body.shelf || "").trim() || null;
    if (out.shelf && out.shelf.length > 50) throw new HttpError(400, "ชื่อชั้นวางยาวเกิน 50 ตัวอักษร");
  }
  if (!partial || body.totalCopies !== undefined) {
    const total = Number(body.totalCopies);
    if (!Number.isInteger(total) || total < 1) {
      throw new HttpError(400, "จำนวนเล่มต้องเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป");
    }
    out.totalCopies = total;
  }
  return out;
}

// GET /api/books?q=&category=&isbn=&available=1
router.get("/", async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 100);
  const category = String(req.query.category || "").trim();
  const isbn = normalizeIsbn(req.query.isbn);
  const onlyAvailable = req.query.available === "1";

  const where = [];
  const params = [];
  if (q) {
    params.push(`%${q}%`);
    where.push(`(b.title ILIKE $${params.length} OR b.author ILIKE $${params.length} OR b.isbn ILIKE $${params.length} OR b.category ILIKE $${params.length} OR b.ddc ILIKE $${params.length} OR b.call_number ILIKE $${params.length})`);
  }
  if (category) {
    params.push(category);
    where.push(`b.category = $${params.length}`);
  }
  if (isbn) {
    params.push(isbn);
    where.push(`b.isbn = $${params.length}`);
  }
  if (onlyAvailable) where.push("b.available_copies > 0");

  const sql = `${BOOK_SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY b.title ASC`;
  const { rows } = await query(sql, params);
  res.json(rows.map(bookView));
});

router.post("/", requireRole("librarian", "admin"), async (req, res) => {
  const input = parseBookInput(req.body);
  try {
    const { rows } = await query(
      `INSERT INTO books (isbn, title, author, category, ddc, call_number, cover_url, description, shelf, total_copies, available_copies)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING id`,
      [input.isbn, input.title, input.author, input.category, input.ddc, input.callNumber, input.coverUrl, input.description, input.shelf, input.totalCopies],
    );
    res.status(201).json(await getBook(rows[0].id));
  } catch (err) {
    if (err.code === "23505") throw new HttpError(409, "ISBN นี้มีในระบบแล้ว");
    throw err;
  }
});

router.put("/:id", requireRole("librarian", "admin"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new HttpError(400, "รหัสหนังสือไม่ถูกต้อง");
  const input = parseBookInput(req.body, { partial: true });
  let oldCover = null;
  let newCover = null;

  try {
    await tx(async (client) => {
      const current = (await client.query("SELECT * FROM books WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!current) throw new HttpError(404, "ไม่พบหนังสือ");
      oldCover = current.cover_url || null;

      const activeLoans = (await client.query(
        "SELECT count(*)::int AS n FROM loans WHERE book_id = $1 AND returned_at IS NULL",
        [id],
      )).rows[0].n;
      const readyHolds = (await client.query(
        "SELECT count(*)::int AS n FROM reservations WHERE book_id = $1 AND status = 'ready'",
        [id],
      )).rows[0].n;

      const total = input.totalCopies ?? current.total_copies;
      if (total < activeLoans) {
        throw new HttpError(409, `ลดจำนวนไม่ได้ เพราะมีหนังสือถูกยืมอยู่ ${activeLoans} เล่ม`);
      }
      const available = total - activeLoans;
      if (available < readyHolds) {
        throw new HttpError(409, `ลดจำนวนไม่ได้ เพราะมีเลขที่จองไว้รอรับ ${readyHolds} เล่ม`);
      }

      newCover = input.coverUrl !== undefined ? input.coverUrl : current.cover_url || null;
      await client.query(
        `UPDATE books SET isbn = $1, title = $2, author = $3, category = $4, ddc = $5, call_number = $6, cover_url = $7,
                          description = $8, shelf = $9, total_copies = $10, available_copies = $11, updated_at = now()
          WHERE id = $12`,
        [
          input.isbn ?? current.isbn,
          input.title ?? current.title,
          input.author !== undefined ? input.author : current.author,
          input.category !== undefined ? input.category : current.category,
          input.ddc !== undefined ? input.ddc : current.ddc,
          input.callNumber !== undefined ? input.callNumber : current.call_number,
          newCover,
          input.description !== undefined ? input.description : current.description,
          input.shelf !== undefined ? input.shelf : current.shelf,
          total,
          available,
          id,
        ],
      );
    });
  } catch (err) {
    if (err.code === "23505") throw new HttpError(409, "ISBN นี้มีในระบบแล้ว");
    throw err;
  }

  if (oldCover && oldCover !== newCover) await removeCoverFile(oldCover);
  res.json(await getBook(id));
});

router.delete("/:id", requireRole("librarian", "admin"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new HttpError(400, "รหัสหนังสือไม่ถูกต้อง");

  let oldCover = null;
  await tx(async (client) => {
    const current = (await client.query("SELECT * FROM books WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!current) throw new HttpError(404, "ไม่พบหนังสือ");
    oldCover = current.cover_url || null;

    const activeLoans = (await client.query(
      "SELECT count(*)::int AS n FROM loans WHERE book_id = $1 AND returned_at IS NULL",
      [id],
    )).rows[0].n;
    if (activeLoans > 0) throw new HttpError(409, "ลบไม่ได้ เพราะยังมีหนังสือถูกยืมอยู่");

    const activeReservations = (await client.query(
      "SELECT count(*)::int AS n FROM reservations WHERE book_id = $1 AND status IN ('waiting', 'ready')",
      [id],
    )).rows[0].n;
    if (activeReservations > 0) throw new HttpError(409, "ลบไม่ได้ เพราะยังมีรายการจองหนังสือเล่มนี้");

    await client.query("DELETE FROM fines WHERE loan_id IN (SELECT id FROM loans WHERE book_id = $1)", [id]);
    await client.query("DELETE FROM loans WHERE book_id = $1", [id]);
    await client.query("DELETE FROM reservations WHERE book_id = $1", [id]);
    await client.query("DELETE FROM books WHERE id = $1", [id]);
  });

  await removeCoverFile(oldCover);
  res.json({ ok: true });
});

export default router;
