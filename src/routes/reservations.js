import { Router } from "express";
import { query, tx, HttpError } from "../db.js";
import { requireAuth, requireRole, isStaff } from "../auth.js";
import { promoteNextReservation } from "../services.js";
import { notifyReservationReady } from "../notify.js";

const router = Router();
router.use(requireAuth);

const RES_SELECT = `
SELECT r.id, r.book_id, r.user_id, r.status, r.created_at, r.ready_at, r.notified_at,
       b.title AS book_title, b.isbn, b.author,
       u.name AS user_name, u.email AS user_email,
       CASE WHEN r.status = 'waiting' THEN (
         SELECT count(*)::int FROM reservations r2
          WHERE r2.book_id = r.book_id AND r2.status = 'waiting'
            AND (r2.created_at < r.created_at OR (r2.created_at = r.created_at AND r2.id <= r.id))
       ) END AS position
  FROM reservations r
  JOIN books b ON b.id = r.book_id
  JOIN users u ON u.id = r.user_id`;

function reservationView(r) {
  return {
    id: r.id,
    bookId: r.book_id,
    userId: r.user_id,
    bookTitle: r.book_title,
    isbn: r.isbn,
    author: r.author || "",
    userName: r.user_name,
    userEmail: r.user_email,
    status: r.status,
    position: r.position ?? null,
    createdAt: r.created_at,
    readyAt: r.ready_at,
    notifiedAt: r.notified_at,
  };
}

router.get("/me", async (req, res) => {
  const { rows } = await query(
    `${RES_SELECT} WHERE r.user_id = $1
      ORDER BY (r.status = 'ready') DESC, (r.status IN ('waiting', 'ready')) DESC, r.created_at DESC
      LIMIT 50`,
    [req.user.id],
  );
  res.json(rows.map(reservationView));
});

// Staff: GET /api/reservations?status=active|waiting|ready|all
router.get("/", requireRole("librarian", "admin"), async (req, res) => {
  const status = String(req.query.status || "active");
  const params = [];
  let where = "";
  if (status === "active") where = "WHERE r.status IN ('waiting', 'ready')";
  else if (["waiting", "ready", "fulfilled", "cancelled", "expired"].includes(status)) {
    params.push(status);
    where = "WHERE r.status = $1";
  }
  const { rows } = await query(`${RES_SELECT} ${where} ORDER BY b.title ASC, r.created_at ASC LIMIT 300`, params);
  res.json(rows.map(reservationView));
});

router.post("/", async (req, res) => {
  const bookId = Number(req.body.bookId);
  if (!Number.isInteger(bookId)) throw new HttpError(400, "รหัสหนังสือไม่ถูกต้อง");

  const id = await tx(async (client) => {
    const book = (await client.query("SELECT * FROM books WHERE id = $1 FOR UPDATE", [bookId])).rows[0];
    if (!book) throw new HttpError(404, "ไม่พบหนังสือ");

    const existing = (await client.query(
      "SELECT 1 FROM reservations WHERE book_id = $1 AND user_id = $2 AND status IN ('waiting', 'ready')",
      [bookId, req.user.id],
    )).rowCount;
    if (existing) throw new HttpError(409, "คุณจองหนังสือเล่มนี้ไว้แล้ว");

    const hasLoan = (await client.query(
      "SELECT 1 FROM loans WHERE book_id = $1 AND user_id = $2 AND returned_at IS NULL",
      [bookId, req.user.id],
    )).rowCount;
    if (hasLoan) throw new HttpError(400, "คุณกำลังยืมหนังสือเล่มนี้อยู่");

    const readyHolds = (await client.query(
      "SELECT count(*)::int AS n FROM reservations WHERE book_id = $1 AND status = 'ready'",
      [bookId],
    )).rows[0].n;
    if (book.available_copies - readyHolds > 0) {
      throw new HttpError(400, "ยังมีเล่มว่างให้ยืม กรุณายืมได้เลย");
    }

    const inserted = await client.query(
      "INSERT INTO reservations (book_id, user_id) VALUES ($1, $2) RETURNING id",
      [bookId, req.user.id],
    );
    return inserted.rows[0].id;
  });

  const row = (await query(`${RES_SELECT} WHERE r.id = $1`, [id])).rows[0];
  res.status(201).json(reservationView(row));
});

router.delete("/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new HttpError(400, "รหัสรายการจองไม่ถูกต้อง");

  const pre = (await query(
    `SELECT r.*, b.title AS book_title FROM reservations r JOIN books b ON b.id = r.book_id WHERE r.id = $1`,
    [id],
  )).rows[0];
  if (!pre) throw new HttpError(404, "ไม่พบรายการจอง");
  if (!isStaff(req.user) && pre.user_id !== req.user.id) {
    throw new HttpError(403, "คุณไม่มีสิทธิ์ยกเลิกรายการจองนี้");
  }
  if (!["waiting", "ready"].includes(pre.status)) {
    throw new HttpError(409, "ยกเลิกรายการจองนี้ไม่ได้");
  }

  let next = null;
  await tx(async (client) => {
    await client.query("SELECT id FROM books WHERE id = $1 FOR UPDATE", [pre.book_id]);
    const current = (await client.query("SELECT * FROM reservations WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!["waiting", "ready"].includes(current.status)) {
      throw new HttpError(409, "ยกเลิกรายการจองนี้ไม่ได้");
    }
    const wasReady = current.status === "ready";
    await client.query("UPDATE reservations SET status = 'cancelled' WHERE id = $1", [id]);
    if (wasReady) next = await promoteNextReservation(client, current.book_id);
  });

  if (next) {
    try {
      await notifyReservationReady(next, pre.book_title);
    } catch (err) {
      console.error("แจ้งเตือนผู้จองคิวถัดไปไม่สำเร็จ:", err.message);
    }
  }

  res.json({
    ok: true,
    promoted: next ? { id: next.id, userId: next.user_id } : null,
  });
});

export default router;
