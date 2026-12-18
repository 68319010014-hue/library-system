import { Router } from "express";
import { query, tx, HttpError } from "../db.js";
import { requireAuth, requireRole, isStaff } from "../auth.js";
import { config } from "../config.js";
import { addDays, diffDays, today } from "../dates.js";
import { promoteNextReservation } from "../services.js";
import { notifyReservationReady } from "../notify.js";
import { normalizeIsbn } from "./books.js";

const router = Router();
router.use(requireAuth);

const LOAN_SELECT = `
SELECT l.id, l.book_id, l.user_id, l.borrowed_at,
       to_char(l.due_date, 'YYYY-MM-DD') AS due_date,
       l.returned_at, l.renew_count,
       b.title AS book_title, b.isbn, b.author,
       u.name AS user_name, u.email AS user_email,
       f.id AS fine_id, f.amount AS fine_amount, f.days_late AS fine_days_late, f.status AS fine_status
  FROM loans l
  JOIN books b ON b.id = l.book_id
  JOIN users u ON u.id = l.user_id
  LEFT JOIN fines f ON f.loan_id = l.id`;

function loanView(row) {
  const active = !row.returned_at;
  const overdueDays = active ? Math.max(0, diffDays(row.due_date, today())) : 0;
  return {
    id: row.id,
    bookId: row.book_id,
    userId: row.user_id,
    bookTitle: row.book_title,
    isbn: row.isbn,
    author: row.author || "",
    userName: row.user_name,
    userEmail: row.user_email,
    borrowedAt: row.borrowed_at,
    dueDate: row.due_date,
    returnedAt: row.returned_at,
    renewCount: row.renew_count,
    active,
    overdueDays,
    estimatedFine: overdueDays * config.finePerDay,
    fine: row.fine_id
      ? { id: row.fine_id, amount: Number(row.fine_amount), daysLate: row.fine_days_late, status: row.fine_status }
      : null,
  };
}

async function fetchLoan(id) {
  const { rows } = await query(`${LOAN_SELECT} WHERE l.id = $1`, [id]);
  return rows[0] ? loanView(rows[0]) : null;
}

router.get("/me", async (req, res) => {
  const active = await query(
    `${LOAN_SELECT} WHERE l.user_id = $1 AND l.returned_at IS NULL ORDER BY l.due_date ASC, l.id ASC`,
    [req.user.id],
  );
  const history = await query(
    `${LOAN_SELECT} WHERE l.user_id = $1 AND l.returned_at IS NOT NULL ORDER BY l.returned_at DESC LIMIT 50`,
    [req.user.id],
  );
  res.json({ active: active.rows.map(loanView), history: history.rows.map(loanView) });
});

// Staff: GET /api/loans?status=active|overdue|returned|all&userId=&q=
router.get("/", requireRole("librarian", "admin"), async (req, res) => {
  const status = String(req.query.status || "active");
  const where = [];
  const params = [];

  if (status === "active") where.push("l.returned_at IS NULL");
  else if (status === "overdue") {
    params.push(today());
    where.push(`l.returned_at IS NULL AND l.due_date < $${params.length}`);
  } else if (status === "returned") where.push("l.returned_at IS NOT NULL");

  if (req.query.userId !== undefined && req.query.userId !== "") {
    const userId = Number(req.query.userId);
    if (!Number.isInteger(userId)) throw new HttpError(400, "รหัสสมาชิกไม่ถูกต้อง");
    params.push(userId);
    where.push(`l.user_id = $${params.length}`);
  }
  const q = String(req.query.q || "").trim().slice(0, 100);
  if (q) {
    params.push(`%${q}%`);
    const p = `$${params.length}`;
    where.push(`(u.name ILIKE ${p} OR u.email ILIKE ${p} OR b.title ILIKE ${p} OR b.isbn ILIKE ${p})`);
  }

  const order = status === "returned" ? "l.returned_at DESC" : "l.due_date ASC, l.id ASC";
  const sql = `${LOAN_SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY ${order} LIMIT 300`;
  const { rows } = await query(sql, params);
  res.json(rows.map(loanView));
});

// Borrow a book. Members borrow for themselves; staff can choose the member.
router.post("/", async (req, res) => {
  const staff = isStaff(req.user);
  let targetUserId = req.user.id;
  if (staff && req.body.userId) {
    targetUserId = Number(req.body.userId);
    if (!Number.isInteger(targetUserId)) throw new HttpError(400, "รหัสสมาชิกไม่ถูกต้อง");
  }
  const bookId = req.body.bookId ? Number(req.body.bookId) : null;
  const isbn = normalizeIsbn(req.body.isbn);
  if (!bookId && !isbn) throw new HttpError(400, "กรุณาระบุหนังสือ (ISBN หรือรหัสหนังสือ)");

  const loanId = await tx(async (client) => {
    const bookRes = bookId
      ? await client.query("SELECT * FROM books WHERE id = $1 FOR UPDATE", [bookId])
      : await client.query("SELECT * FROM books WHERE isbn = $1 FOR UPDATE", [isbn]);
    const book = bookRes.rows[0];
    if (!book) throw new HttpError(404, "ไม่พบหนังสือ (ตรวจสอบ ISBN อีกครั้ง)");

    // ล็อกแถวสมาชิกด้วย เพื่อให้การยืมของคนเดียวกันทำทีละรายการ
    // (กันโควตายืมเกิน และกันค่าปรับค้างที่เพิ่งถูกสร้างพร้อมกัน)
    const member = (await client.query("SELECT id, name, active FROM users WHERE id = $1 FOR UPDATE", [targetUserId])).rows[0];
    if (!member) throw new HttpError(404, "ไม่พบข้อมูลสมาชิก");
    if (!member.active) throw new HttpError(409, "บัญชีสมาชิกนี้ถูกระงับการใช้งาน");

    const unpaid = (await client.query(
      "SELECT count(*)::int AS n FROM fines WHERE user_id = $1 AND status = 'unpaid'",
      [targetUserId],
    )).rows[0].n;
    if (unpaid > 0) throw new HttpError(409, "สมาชิกมีค่าปรับค้างชำระ กรุณาชำระค่าปรับก่อนยืม");

    const activeCount = (await client.query(
      "SELECT count(*)::int AS n FROM loans WHERE user_id = $1 AND returned_at IS NULL",
      [targetUserId],
    )).rows[0].n;
    if (activeCount >= config.maxLoans) {
      throw new HttpError(409, `ยืมหนังสือได้สูงสุด ${config.maxLoans} เล่มต่อคน`);
    }

    const readyHolds = (await client.query(
      "SELECT count(*)::int AS n FROM reservations WHERE book_id = $1 AND status = 'ready'",
      [book.id],
    )).rows[0].n;
    const myReady = (await client.query(
      `SELECT id FROM reservations
        WHERE book_id = $1 AND user_id = $2 AND status = 'ready'
        ORDER BY ready_at ASC LIMIT 1 FOR UPDATE`,
      [book.id, targetUserId],
    )).rows[0];

    if (book.available_copies - readyHolds <= 0 && !myReady) {
      throw new HttpError(
        409,
        readyHolds > 0 ? "หนังสือเล่มนี้ถูกจองไว้ รอผู้จองมารับ" : "หนังสือไม่มีเล่มว่างให้ยืม",
      );
    }

    await client.query(
      "UPDATE books SET available_copies = available_copies - 1, updated_at = now() WHERE id = $1",
      [book.id],
    );

    // Use the member's ready hold, or close their own waiting reservation.
    if (myReady) {
      await client.query("UPDATE reservations SET status = 'fulfilled' WHERE id = $1", [myReady.id]);
    }
    await client.query(
      `UPDATE reservations SET status = 'fulfilled'
        WHERE book_id = $1 AND user_id = $2 AND status = 'waiting'`,
      [book.id, targetUserId],
    );

    const dueDate = addDays(today(), config.loanDays);
    const inserted = await client.query(
      `INSERT INTO loans (book_id, user_id, due_date, issued_by)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [book.id, targetUserId, dueDate, req.user.id],
    );
    return inserted.rows[0].id;
  });

  res.status(201).json(await fetchLoan(loanId));
});

// Return a book. The borrower or staff can do this.
router.post("/:id/return", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new HttpError(400, "รหัสรายการยืมไม่ถูกต้อง");

  const result = await tx(async (client) => {
    const pre = (await client.query("SELECT id, book_id FROM loans WHERE id = $1", [id])).rows[0];
    if (!pre) throw new HttpError(404, "ไม่พบรายการยืม");

    const book = (await client.query("SELECT * FROM books WHERE id = $1 FOR UPDATE", [pre.book_id])).rows[0];
    const loan = (await client.query("SELECT * FROM loans WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (loan.returned_at) throw new HttpError(409, "รายการนี้คืนหนังสือแล้ว");
    if (!isStaff(req.user) && loan.user_id !== req.user.id) {
      throw new HttpError(403, "คุณไม่มีสิทธิ์คืนรายการยืมนี้");
    }
    // ล็อกแถวสมาชิกเพื่อให้การสร้างค่าปรับกับการยืมครั้งถัดไปของคนนี้เรียงลำดับกัน
    await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [loan.user_id]);

    const daysLate = Math.max(0, diffDays(loan.due_date, today()));
    const amount = daysLate * config.finePerDay;

    await client.query("UPDATE loans SET returned_at = now() WHERE id = $1", [id]);
    await client.query(
      "UPDATE books SET available_copies = available_copies + 1, updated_at = now() WHERE id = $1",
      [loan.book_id],
    );
    if (amount > 0) {
      await client.query(
        "INSERT INTO fines (loan_id, user_id, amount, days_late) VALUES ($1, $2, $3, $4)",
        [id, loan.user_id, amount, daysLate],
      );
    }

    const next = await promoteNextReservation(client, loan.book_id);
    return { daysLate, amount, next, bookTitle: book.title };
  });

  if (result.next) {
    try {
      await notifyReservationReady(result.next, result.bookTitle);
    } catch (err) {
      console.error("แจ้งเตือนผู้จองคิวถัดไปไม่สำเร็จ:", err.message);
    }
  }

  res.json({
    ok: true,
    daysLate: result.daysLate,
    fine: result.amount,
    loan: await fetchLoan(id),
    promotedReservation: result.next ? { id: result.next.id, userId: result.next.user_id } : null,
  });
});

// Renew a loan: extend the due date by LOAN_DAYS.
router.post("/:id/renew", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new HttpError(400, "รหัสรายการยืมไม่ถูกต้อง");

  await tx(async (client) => {
    const pre = (await client.query("SELECT id, book_id FROM loans WHERE id = $1", [id])).rows[0];
    if (!pre) throw new HttpError(404, "ไม่พบรายการยืม");

    await client.query("SELECT id FROM books WHERE id = $1 FOR UPDATE", [pre.book_id]);
    const loan = (await client.query("SELECT * FROM loans WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!isStaff(req.user) && loan.user_id !== req.user.id) {
      throw new HttpError(403, "คุณไม่มีสิทธิ์ต่ออายุรายการยืมนี้");
    }
    if (loan.returned_at) throw new HttpError(409, "รายการนี้คืนหนังสือแล้ว");
    if (diffDays(loan.due_date, today()) > 0) {
      throw new HttpError(409, "เลยกำหนดคืนแล้ว ต่ออายุไม่ได้ กรุณานำหนังสือมาคืน");
    }
    if (loan.renew_count >= config.maxRenewals) {
      throw new HttpError(409, `ต่ออายุได้สูงสุด ${config.maxRenewals} ครั้ง`);
    }
    const waiting = (await client.query(
      "SELECT 1 FROM reservations WHERE book_id = $1 AND status = 'waiting' LIMIT 1",
      [loan.book_id],
    )).rowCount;
    if (waiting) throw new HttpError(409, "มีการจองคิวรออยู่ ไม่สามารถต่ออายุได้");

    const newDue = addDays(loan.due_date, config.loanDays);
    await client.query(
      "UPDATE loans SET due_date = $1, renew_count = renew_count + 1, reminded_at = NULL WHERE id = $2",
      [newDue, id],
    );
  });

  res.json(await fetchLoan(id));
});

export default router;
