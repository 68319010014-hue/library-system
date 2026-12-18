import { Router } from "express";
import { query, HttpError } from "../db.js";
import { requireAuth, requireRole, userView } from "../auth.js";
import { config } from "../config.js";
import { diffDays, today } from "../dates.js";
import { sendCsv } from "../csv.js";
import { sendTablePdf } from "../pdf.js";

const router = Router();
router.use(requireAuth, requireRole("librarian", "admin"));

function formatOf(req) {
  const f = String(req.query.format || "json").toLowerCase();
  return ["json", "csv", "pdf"].includes(f) ? f : "json";
}

async function popularRows(limit) {
  const { rows } = await query(
    `SELECT b.id, b.title, b.isbn, b.author, b.category, b.ddc, b.call_number, count(l.id)::int AS borrow_count
       FROM books b
       JOIN loans l ON l.book_id = b.id
      GROUP BY b.id
      ORDER BY borrow_count DESC, b.title ASC
      LIMIT $1`,
    [limit],
  );
  return rows.map((r, i) => ({
    rank: i + 1,
    title: r.title,
    isbn: r.isbn,
    author: r.author || "",
    category: r.category || "",
    ddc: r.ddc || "",
    callNumber: r.call_number || "",
    borrowCount: r.borrow_count,
  }));
}

async function overdueRows() {
  const { rows } = await query(
    `SELECT l.id, b.title AS book_title, b.isbn, u.name AS user_name, u.email AS user_email,
            to_char(l.due_date, 'YYYY-MM-DD') AS due_date
       FROM loans l
       JOIN books b ON b.id = l.book_id
       JOIN users u ON u.id = l.user_id
      WHERE l.returned_at IS NULL AND l.due_date < $1
      ORDER BY l.due_date ASC, l.id ASC`,
    [today()],
  );
  return rows.map((r, i) => {
    const daysLate = Math.max(0, diffDays(r.due_date, today()));
    return {
      rank: i + 1,
      loanId: r.id,
      bookTitle: r.book_title,
      isbn: r.isbn,
      userName: r.user_name,
      userEmail: r.user_email,
      dueDate: r.due_date,
      daysLate,
      estimatedFine: daysLate * config.finePerDay,
    };
  });
}

const OVERDUE_COLUMNS = [
  { header: "ลำดับ", key: "rank", width: 0.5, align: "center" },
  { header: "ชื่อหนังสือ", key: "bookTitle", width: 2.4 },
  { header: "ISBN", key: "isbn", width: 1.3 },
  { header: "ผู้ยืม", key: "userName", width: 1.5 },
  { header: "อีเมล", value: (r) => r.userEmail, width: 2 },
  { header: "กำหนดคืน", key: "dueDate", width: 1.1 },
  { header: "เลยกำหนด (วัน)", key: "daysLate", width: 0.9, align: "center" },
  { header: "ค่าปรับประมาณ (บาท)", value: (r) => r.estimatedFine, width: 1, align: "right" },
];

const POPULAR_COLUMNS = [
  { header: "อันดับ", key: "rank", width: 0.5, align: "center" },
  { header: "ชื่อหนังสือ", key: "title", width: 3 },
  { header: "ISBN", key: "isbn", width: 1.3 },
  { header: "เลขเรียกหนังสือ", key: "callNumber", width: 1.3 },
  { header: "ผู้แต่ง", key: "author", width: 1.6 },
  { header: "หมวดหมู่", key: "category", width: 1.4 },
  { header: "จำนวนครั้งที่ยืม", key: "borrowCount", width: 1, align: "center" },
];

const STOCK_COLUMNS = [
  { header: "ลำดับ", key: "rank", width: 0.4, align: "center" },
  { header: "ชื่อหนังสือ", key: "title", width: 2.3 },
  { header: "ISBN", key: "isbn", width: 1.2 },
  { header: "เลขเรียกหนังสือ", key: "callNumber", width: 1.3 },
  { header: "หมวดหมู่", key: "category", width: 1.4 },
  { header: "ชั้นวาง", key: "shelf", width: 0.5, align: "center" },
  { header: "ทั้งหมด", key: "totalCopies", width: 0.6, align: "center" },
  { header: "คงเหลือ", key: "availableCopies", width: 0.6, align: "center" },
  { header: "ถูกยืม", key: "onLoan", width: 0.5, align: "center" },
  { header: "พร้อมยืม", key: "freeToBorrow", width: 0.6, align: "center" },
];

const NEVER_BORROWED_COLUMNS = [
  { header: "ลำดับ", key: "rank", width: 0.4, align: "center" },
  { header: "ชื่อหนังสือ", key: "title", width: 2.4 },
  { header: "ISBN", key: "isbn", width: 1.2 },
  { header: "เลขเรียกหนังสือ", key: "callNumber", width: 1.2 },
  { header: "ผู้แต่ง", key: "author", width: 1.5 },
  { header: "หมวดหมู่", key: "category", width: 1.5 },
  { header: "ชั้นวาง", key: "shelf", width: 0.5, align: "center" },
  { header: "จำนวนเล่ม", key: "totalCopies", width: 0.6, align: "center" },
  { header: "วันที่เพิ่ม", key: "addedDate", width: 1.0, align: "center" },
];

const FINES_MONTHLY_COLUMNS = [
  { header: "เดือน (ปี-เดือน)", key: "month", width: 1.0, align: "center" },
  { header: "รายการทั้งหมด", key: "totalCount", width: 0.8, align: "center" },
  { header: "ชำระแล้ว (รายการ)", key: "paidCount", width: 0.8, align: "center" },
  { header: "ยอดชำระแล้ว (บาท)", key: "paidAmount", width: 1.1, align: "right" },
  { header: "ค้างชำระ (รายการ)", key: "unpaidCount", width: 0.8, align: "center" },
  { header: "ยอดค้างชำระ (บาท)", key: "unpaidAmount", width: 1.1, align: "right" },
  { header: "รวมค่าปรับ (บาท)", key: "totalAmount", width: 1.1, align: "right" },
];

const MEMBER_COLUMNS = [
  { header: "ลำดับ", key: "rank", width: 0.5, align: "center" },
  { header: "ชื่อหนังสือ", key: "bookTitle", width: 2.4 },
  { header: "ISBN", key: "isbn", width: 1.2 },
  { header: "เลขเรียกหนังสือ", key: "callNumber", width: 1.2 },
  { header: "วันที่ยืม", key: "borrowedDate", width: 1.1 },
  { header: "กำหนดคืน", key: "dueDate", width: 1.2 },
  { header: "วันที่คืน", key: "returnedDate", width: 1.2 },
  { header: "ต่ออายุ (ครั้ง)", key: "renewCount", width: 0.7, align: "center" },
  { header: "สถานะ", key: "statusLabel", width: 1.1, align: "center" },
  { header: "ค่าปรับ (บาท)", value: (r) => (r.fineAmount == null ? "-" : r.fineAmount), width: 0.9, align: "right" },
];

router.get("/summary", async (req, res) => {
  const now = today();
  const [books, loans, members, reservations, fines, popular, recent] = await Promise.all([
    query(`SELECT count(*)::int AS titles, COALESCE(sum(total_copies), 0)::int AS total_copies,
                  COALESCE(sum(available_copies), 0)::int AS available_copies FROM books`),
    query(`SELECT count(*) FILTER (WHERE returned_at IS NULL)::int AS active,
                  count(*) FILTER (WHERE returned_at IS NULL AND due_date < $1)::int AS overdue,
                  count(*)::int AS total FROM loans`, [now]),
    query(`SELECT count(*)::int AS n FROM users WHERE role = 'member'`),
    query(`SELECT count(*) FILTER (WHERE status = 'waiting')::int AS waiting,
                  count(*) FILTER (WHERE status = 'ready')::int AS ready
             FROM reservations`),
    query(`SELECT COALESCE(sum(amount) FILTER (WHERE status = 'unpaid'), 0)::float AS unpaid_amount,
                  count(*) FILTER (WHERE status = 'unpaid')::int AS unpaid_count,
                  COALESCE(sum(amount) FILTER (WHERE status = 'paid'), 0)::float AS paid_amount FROM fines`),
    popularRows(5),
    query(`SELECT l.id, b.title AS book_title, u.name AS user_name,
                  to_char(l.borrowed_at, 'YYYY-MM-DD') AS borrowed_date,
                  to_char(l.due_date, 'YYYY-MM-DD') AS due_date,
                  to_char(l.returned_at, 'YYYY-MM-DD') AS returned_date
             FROM loans l JOIN books b ON b.id = l.book_id JOIN users u ON u.id = l.user_id
            ORDER BY l.borrowed_at DESC, l.id DESC LIMIT 5`),
  ]);

  res.json({
    books: {
      titles: books.rows[0].titles,
      totalCopies: books.rows[0].total_copies,
      availableCopies: books.rows[0].available_copies,
    },
    loans: {
      active: loans.rows[0].active,
      overdue: loans.rows[0].overdue,
      total: loans.rows[0].total,
    },
    members: members.rows[0].n,
    reservations: {
      waiting: reservations.rows[0].waiting,
      ready: reservations.rows[0].ready,
    },
    fines: {
      unpaidAmount: fines.rows[0].unpaid_amount,
      unpaidCount: fines.rows[0].unpaid_count,
      paidAmount: fines.rows[0].paid_amount,
    },
    popular,
    recent: recent.rows.map((r) => ({
      id: r.id,
      bookTitle: r.book_title,
      userName: r.user_name,
      borrowedDate: r.borrowed_date,
      dueDate: r.due_date,
      returnedDate: r.returned_date,
    })),
  });
});

router.get("/overdue", async (req, res) => {
  const rows = await overdueRows();
  const format = formatOf(req);
  if (format === "csv") return sendCsv(res, "overdue-report.csv", OVERDUE_COLUMNS, rows);
  if (format === "pdf") {
    return sendTablePdf(res, "overdue-report.pdf", {
      title: "รายงานหนังสือค้างส่ง (เลยกำหนดคืน)",
      subtitle: `วันที่ออกรายงาน: ${today()} | จำนวน ${rows.length} รายการ | ค่าปรับ ${config.finePerDay} บาทต่อวัน`,
      columns: OVERDUE_COLUMNS,
      rows,
      emptyText: "ไม่มีหนังสือค้างส่ง",
    });
  }
  res.json(rows);
});

router.get("/popular", async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 100);
  const rows = await popularRows(limit);
  const format = formatOf(req);
  if (format === "csv") return sendCsv(res, "popular-books.csv", POPULAR_COLUMNS, rows);
  if (format === "pdf") {
    return sendTablePdf(res, "popular-books.pdf", {
      title: "รายงานหนังสือยอดนิยม",
      subtitle: `วันที่ออกรายงาน: ${today()} | ${limit} อันดับแรก เรียงตามจำนวนครั้งที่ยืม`,
      columns: POPULAR_COLUMNS,
      rows,
      emptyText: "ยังไม่มีข้อมูลการยืม",
    });
  }
  res.json(rows);
});

async function stockRows() {
  const { rows } = await query(
    `SELECT b.id, b.isbn, b.title, b.author, b.category, b.ddc, b.call_number, b.shelf,
            b.total_copies, b.available_copies,
            (SELECT count(*)::int FROM loans l WHERE l.book_id = b.id AND l.returned_at IS NULL) AS on_loan,
            (SELECT count(*)::int FROM reservations r WHERE r.book_id = b.id AND r.status = 'ready') AS held,
            (SELECT count(*)::int FROM reservations r WHERE r.book_id = b.id AND r.status = 'waiting') AS waiting
       FROM books b
      ORDER BY b.call_number NULLS LAST, b.title ASC`,
  );
  return rows.map((r, i) => {
    const held = r.held ?? 0;
    return {
      rank: i + 1,
      title: r.title,
      isbn: r.isbn,
      callNumber: r.call_number || "",
      category: r.category || "",
      shelf: r.shelf || "",
      totalCopies: r.total_copies,
      availableCopies: r.available_copies,
      onLoan: r.on_loan,
      held,
      waiting: r.waiting,
      freeToBorrow: Math.max(0, r.available_copies - held),
    };
  });
}

async function neverBorrowedRows() {
  const { rows } = await query(
    `SELECT b.id, b.isbn, b.title, b.author, b.category, b.call_number, b.shelf, b.total_copies,
            to_char(b.created_at, 'YYYY-MM-DD') AS added_date
       FROM books b
      WHERE NOT EXISTS (SELECT 1 FROM loans l WHERE l.book_id = b.id)
      ORDER BY b.title ASC`,
  );
  return rows.map((r, i) => ({
    rank: i + 1,
    title: r.title,
    isbn: r.isbn,
    author: r.author || "",
    callNumber: r.call_number || "",
    category: r.category || "",
    shelf: r.shelf || "",
    totalCopies: r.total_copies,
    addedDate: r.added_date,
  }));
}

async function finesMonthlyRows() {
  const { rows } = await query(
    `SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month,
            count(*)::int AS total_count,
            count(*) FILTER (WHERE status = 'paid')::int AS paid_count,
            COALESCE(sum(amount) FILTER (WHERE status = 'paid'), 0)::float AS paid_amount,
            count(*) FILTER (WHERE status = 'unpaid')::int AS unpaid_count,
            COALESCE(sum(amount) FILTER (WHERE status = 'unpaid'), 0)::float AS unpaid_amount,
            COALESCE(sum(amount), 0)::float AS total_amount
       FROM fines
      GROUP BY 1
      ORDER BY 1 DESC`,
  );
  return rows.map((r) => ({
    month: r.month,
    totalCount: r.total_count,
    paidCount: r.paid_count,
    paidAmount: r.paid_amount,
    unpaidCount: r.unpaid_count,
    unpaidAmount: r.unpaid_amount,
    totalAmount: r.total_amount,
  }));
}

// สต็อกหนังสือคงเหลือรายชื่อเรื่อง
router.get("/stock", async (req, res) => {
  const rows = await stockRows();
  const format = formatOf(req);
  if (format === "csv") return sendCsv(res, "stock-report.csv", STOCK_COLUMNS, rows);
  if (format === "pdf") {
    const free = rows.reduce((sum, r) => sum + r.freeToBorrow, 0);
    return sendTablePdf(res, "stock-report.pdf", {
      title: "รายงานสต็อกหนังสือคงเหลือ",
      subtitle: `วันที่ออกรายงาน: ${today()} | ${rows.length} ชื่อเรื่อง | พร้อมให้ยืมรวม ${free} เล่ม`,
      columns: STOCK_COLUMNS,
      rows,
      emptyText: "ยังไม่มีหนังสือในคลัง",
    });
  }
  res.json(rows);
});

// หนังสือที่ไม่เคยถูกยืมเลย
router.get("/never-borrowed", async (req, res) => {
  const rows = await neverBorrowedRows();
  const format = formatOf(req);
  if (format === "csv") return sendCsv(res, "never-borrowed.csv", NEVER_BORROWED_COLUMNS, rows);
  if (format === "pdf") {
    return sendTablePdf(res, "never-borrowed.pdf", {
      title: "รายงานหนังสือที่ไม่เคยถูกยืม",
      subtitle: `วันที่ออกรายงาน: ${today()} | จำนวน ${rows.length} ชื่อเรื่อง`,
      columns: NEVER_BORROWED_COLUMNS,
      rows,
      emptyText: "หนังสือทุกเล่มเคยถูกยืมแล้ว",
    });
  }
  res.json(rows);
});

// สรุปค่าปรับรายเดือน (ตามเดือนที่บันทึกค่าปรับ)
router.get("/fines-monthly", async (req, res) => {
  const rows = await finesMonthlyRows();
  const format = formatOf(req);
  if (format === "csv") return sendCsv(res, "fines-monthly.csv", FINES_MONTHLY_COLUMNS, rows);
  if (format === "pdf") {
    const total = rows.reduce((sum, r) => sum + r.totalAmount, 0);
    return sendTablePdf(res, "fines-monthly.pdf", {
      title: "รายงานค่าปรับรายเดือน",
      subtitle: `วันที่ออกรายงาน: ${today()} | ${rows.length} เดือน | รวมค่าปรับทั้งหมด ${total} บาท`,
      columns: FINES_MONTHLY_COLUMNS,
      rows,
      emptyText: "ยังไม่มีข้อมูลค่าปรับ",
    });
  }
  res.json(rows);
});

// Staff: list members for pickers and the per-member history report.
router.get("/members", async (req, res) => {
  const q = String(req.query.q || "").trim();
  const params = [];
  let where = "";
  if (q) {
    params.push(`%${q}%`);
    where = "WHERE u.name ILIKE $1 OR u.email ILIKE $1";
  }
  const { rows } = await query(
    `SELECT u.id, u.name, u.email, u.active, u.phone,
            (SELECT count(*)::int FROM loans l WHERE l.user_id = u.id) AS total_loans,
            (SELECT count(*)::int FROM loans l WHERE l.user_id = u.id AND l.returned_at IS NULL) AS active_loans,
            (SELECT count(*)::int FROM fines f WHERE f.user_id = u.id AND f.status = 'unpaid') AS unpaid_fines
       FROM users u ${where}
      ORDER BY u.name ASC`,
    params,
  );
  res.json(rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    active: r.active,
    phone: r.phone || "",
    totalLoans: r.total_loans,
    activeLoans: r.active_loans,
    unpaidFines: r.unpaid_fines,
  })));
});

router.get("/member/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new HttpError(400, "รหัสสมาชิกไม่ถูกต้อง");

  const user = (await query(
    "SELECT id, name, email, role, active, phone, line_user_id, created_at FROM users WHERE id = $1",
    [id],
  )).rows[0];
  if (!user) throw new HttpError(404, "ไม่พบสมาชิก");

  const { rows } = await query(
    `SELECT l.id, b.title AS book_title, b.isbn, b.call_number,
            to_char(l.borrowed_at, 'YYYY-MM-DD') AS borrowed_date,
            to_char(l.due_date, 'YYYY-MM-DD') AS due_date,
            to_char(l.returned_at, 'YYYY-MM-DD') AS returned_date,
            l.renew_count,
            f.amount AS fine_amount, f.days_late AS fine_days_late, f.status AS fine_status
       FROM loans l
       JOIN books b ON b.id = l.book_id
       LEFT JOIN fines f ON f.loan_id = l.id
      WHERE l.user_id = $1
      ORDER BY l.borrowed_at DESC, l.id DESC`,
    [id],
  );

  const now = today();
  const loans = rows.map((r, i) => {
    const active = !r.returned_date;
    const overdueDays = active ? Math.max(0, diffDays(r.due_date, now)) : 0;
    const statusLabel = !active ? "คืนแล้ว" : overdueDays > 0 ? "เลยกำหนด" : "กำลังยืม";
    return {
      rank: i + 1,
      bookTitle: r.book_title,
      isbn: r.isbn,
      callNumber: r.call_number || "",
      borrowedDate: r.borrowed_date,
      dueDate: r.due_date,
      returnedDate: r.returned_date || "-",
      renewCount: r.renew_count,
      status: active ? (overdueDays > 0 ? "overdue" : "active") : "returned",
      statusLabel,
      overdueDays,
      fineAmount: r.fine_amount == null ? null : Number(r.fine_amount),
      fineStatus: r.fine_status || null,
    };
  });

  const summary = {
    totalBorrowed: loans.length,
    activeLoans: loans.filter((l) => l.status !== "returned").length,
    overdueLoans: loans.filter((l) => l.status === "overdue").length,
    totalFine: loans.reduce((sum, l) => sum + (l.fineAmount || 0), 0),
    unpaidFine: loans.filter((l) => l.fineStatus === "unpaid").reduce((sum, l) => sum + (l.fineAmount || 0), 0),
  };

  const format = formatOf(req);
  if (format === "csv") return sendCsv(res, `member-${id}-history.csv`, MEMBER_COLUMNS, loans);
  if (format === "pdf") {
    return sendTablePdf(res, `member-${id}-history.pdf`, {
      title: `ประวัติการยืม: ${user.name}`,
      subtitle: `อีเมล: ${user.email} | วันที่ออกรายงาน: ${now} | ยืมทั้งหมด ${summary.totalBorrowed} ครั้ง | กำลังยืม ${summary.activeLoans} | ค้างส่ง ${summary.overdueLoans} | ค่าปรับค้างชำระ ${summary.unpaidFine} บาท`,
      columns: MEMBER_COLUMNS,
      rows: loans,
      emptyText: "ยังไม่มีประวัติการยืม",
    });
  }
  res.json({ member: userView(user), summary, loans });
});

export default router;
