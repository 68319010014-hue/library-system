import { Router } from "express";
import { query, tx, HttpError } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";

const router = Router();
router.use(requireAuth);

const FINE_SELECT = `
SELECT f.id, f.loan_id, f.user_id, f.amount, f.days_late, f.status, f.created_at, f.paid_at,
       u.name AS user_name, u.email AS user_email,
       b.title AS book_title, b.isbn, to_char(l.due_date, 'YYYY-MM-DD') AS due_date
  FROM fines f
  JOIN users u ON u.id = f.user_id
  JOIN loans l ON l.id = f.loan_id
  JOIN books b ON b.id = l.book_id`;

function fineView(f) {
  return {
    id: f.id,
    loanId: f.loan_id,
    userId: f.user_id,
    userName: f.user_name,
    userEmail: f.user_email,
    bookTitle: f.book_title,
    isbn: f.isbn,
    dueDate: f.due_date,
    amount: Number(f.amount),
    daysLate: f.days_late,
    status: f.status,
    createdAt: f.created_at,
    paidAt: f.paid_at,
  };
}

router.get("/me", async (req, res) => {
  const { rows } = await query(`${FINE_SELECT} WHERE f.user_id = $1 ORDER BY f.created_at DESC`, [req.user.id]);
  res.json(rows.map(fineView));
});

router.get("/", requireRole("librarian", "admin"), async (req, res) => {
  const status = String(req.query.status || "");
  const params = [];
  let where = "";
  if (status === "unpaid" || status === "paid") {
    params.push(status);
    where = "WHERE f.status = $1";
  }
  const { rows } = await query(`${FINE_SELECT} ${where} ORDER BY f.created_at DESC LIMIT 300`, params);
  res.json(rows.map(fineView));
});

router.post("/:id/pay", requireRole("librarian", "admin"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new HttpError(400, "รหัสค่าปรับไม่ถูกต้อง");

  const fine = await tx(async (client) => {
    const current = (await client.query("SELECT * FROM fines WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!current) throw new HttpError(404, "ไม่พบรายการค่าปรับ");
    if (current.status === "paid") throw new HttpError(409, "รายการนี้ชำระค่าปรับแล้ว");
    await client.query(
      "UPDATE fines SET status = 'paid', paid_at = now(), paid_by = $1 WHERE id = $2",
      [req.user.id, id],
    );
    return id;
  });

  const { rows } = await query(`${FINE_SELECT} WHERE f.id = $1`, [fine]);
  res.json(fineView(rows[0]));
});

export default router;
