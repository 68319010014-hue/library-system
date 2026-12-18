import { query, tx } from "./db.js";
import { config } from "./config.js";
import { today, addDays, diffDays } from "./dates.js";
import { notifyUser, notifyReservationReady } from "./notify.js";

// Promote the first waiting reservation for a book to "ready".
// Must be called inside a transaction where the book row is locked.
export async function promoteNextReservation(client, bookId) {
  const { rows } = await client.query(
    `SELECT r.id, r.book_id, r.user_id
       FROM reservations r
      WHERE r.book_id = $1 AND r.status = 'waiting'
      ORDER BY r.created_at ASC, r.id ASC
      LIMIT 1
      FOR UPDATE OF r`,
    [bookId],
  );
  if (!rows.length) return null;
  const next = rows[0];
  await client.query(
    "UPDATE reservations SET status = 'ready', ready_at = now(), notified_at = NULL WHERE id = $1",
    [next.id],
  );
  return next;
}

// 1) Remind members about loans that are due soon.
// 2) Remind members again about loans that are overdue (repeat every OVERDUE_REMIND_DAYS days).
// 3) Expire holds that were not picked up.
export async function runNotificationWorker() {
  const summary = { dueSoon: 0, overdueReminded: 0, expiredHolds: 0, readyNotified: 0 };

  const due = await query(
    `SELECT l.id, l.user_id, to_char(l.due_date, 'YYYY-MM-DD') AS due_date, b.title
       FROM loans l
       JOIN books b ON b.id = l.book_id
      WHERE l.returned_at IS NULL
        AND l.reminded_at IS NULL
        AND l.due_date >= $1
        AND l.due_date <= $2`,
    [today(), addDays(today(), config.dueSoonDays)],
  );
  for (const loan of due.rows) {
    let claimed = false;
    try {
      // จองสิทธิ์ส่งก่อน แล้วค่อยส่ง: กันแจ้งเตือนซ้ำเมื่อตัวตรวจทำงานพร้อมกัน
      const claim = await query(
        "UPDATE loans SET reminded_at = now() WHERE id = $1 AND reminded_at IS NULL AND returned_at IS NULL RETURNING id",
        [loan.id],
      );
      if (!claim.rowCount) continue;
      claimed = true;
      await notifyUser({
        userId: loan.user_id,
        type: "due_soon",
        title: "หนังสือใกล้ครบกำหนดคืน",
        body: `หนังสือ "${loan.title}" ครบกำหนดคืนวันที่ ${loan.due_date} กรุณาคืนหรือต่ออายุภายในกำหนด`,
      });
      summary.dueSoon++;
    } catch (err) {
      console.error("แจ้งเตือนใกล้ครบกำหนดไม่สำเร็จ:", err.message);
      if (claimed) await query("UPDATE loans SET reminded_at = NULL WHERE id = $1", [loan.id]).catch(() => {});
    }
  }

  const overdue = await query(
    `SELECT l.id, l.user_id, to_char(l.due_date, 'YYYY-MM-DD') AS due_date, b.title
       FROM loans l
       JOIN books b ON b.id = l.book_id
      WHERE l.returned_at IS NULL
        AND l.due_date < $1
        AND (l.overdue_reminded_at IS NULL
             OR l.overdue_reminded_at < now() - ($2::int * interval '1 day'))
      ORDER BY l.due_date ASC, l.id ASC`,
    [today(), config.overdueRemindDays],
  );
  for (const loan of overdue.rows) {
    let claimed = false;
    try {
      const claim = await query(
        `UPDATE loans
            SET overdue_reminded_at = now()
          WHERE id = $1
            AND returned_at IS NULL
            AND due_date < $2
            AND (overdue_reminded_at IS NULL
                 OR overdue_reminded_at < now() - ($3::int * interval '1 day'))
          RETURNING id`,
        [loan.id, today(), config.overdueRemindDays],
      );
      if (!claim.rowCount) continue;
      claimed = true;
      const daysLate = Math.max(1, diffDays(loan.due_date, today()));
      const fine = daysLate * config.finePerDay;
      await notifyUser({
        userId: loan.user_id,
        type: "overdue",
        title: "หนังสือเลยกำหนดคืนแล้ว",
        body: `หนังสือ "${loan.title}" เลยกำหนดคืน ${daysLate} วัน (กำหนดคืน ${loan.due_date}) ค่าปรับประมาณ ${fine} บาท กรุณาคืนหนังสือโดยเร็ว`,
      });
      summary.overdueReminded++;
    } catch (err) {
      console.error("แจ้งเตือนหนังสือเกินกำหนดไม่สำเร็จ:", err.message);
      if (claimed) await query("UPDATE loans SET overdue_reminded_at = NULL WHERE id = $1", [loan.id]).catch(() => {});
    }
  }

  const expired = await query(
    `SELECT r.id, r.book_id, b.title
       FROM reservations r
       JOIN books b ON b.id = r.book_id
      WHERE r.status = 'ready'
        AND r.ready_at < now() - ($1::int * interval '1 day')`,
    [config.holdDays],
  );
  for (const r of expired.rows) {
    try {
      let changed = false;
      const next = await tx(async (client) => {
        await client.query("SELECT id FROM books WHERE id = $1 FOR UPDATE", [r.book_id]);
        const upd = await client.query(
          "UPDATE reservations SET status = 'expired' WHERE id = $1 AND status = 'ready'",
          [r.id],
        );
        if (!upd.rowCount) return null;
        changed = true;
        return promoteNextReservation(client, r.book_id);
      });
      if (changed) summary.expiredHolds++;
      if (next) {
        await notifyReservationReady(next, r.title);
        summary.readyNotified++;
      }
    } catch (err) {
      console.error("หมดเวลาจองไม่สำเร็จ:", err.message);
    }
  }

  return summary;
}
