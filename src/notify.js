import nodemailer from "nodemailer";
import { config } from "./config.js";
import { query } from "./db.js";

let transporter = null;

function getTransporter() {
  if (!config.smtp.host) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    });
  }
  return transporter;
}

async function sendEmail(to, subject, text) {
  const t = getTransporter();
  if (!t) return false;
  await t.sendMail({ from: config.smtp.from, to, subject, text });
  return true;
}

async function sendLine(user, text) {
  if (!config.lineToken || !user.line_user_id) return false;
  const res = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.lineToken}`,
    },
    body: JSON.stringify({ to: user.line_user_id, messages: [{ type: "text", text }] }),
  });
  if (!res.ok) throw new Error(`LINE API ตอบกลับ ${res.status}`);
  return true;
}

// Always stores an in-app notification. Also sends email / LINE when configured.
export async function notifyUser({ userId, type, title, body }) {
  const { rows } = await query(
    "SELECT id, name, email, line_user_id FROM users WHERE id = $1",
    [userId],
  );
  const user = rows[0];
  if (!user) return null;

  const channels = ["in_app"];
  let status = "sent";

  if (getTransporter()) {
    try {
      await sendEmail(user.email, title, body);
      channels.push("email");
    } catch (err) {
      console.error("ส่งอีเมลไม่สำเร็จ:", err.message);
      status = "email_failed";
    }
  }

  if (config.lineToken && user.line_user_id) {
    try {
      await sendLine(user, `${title}\n${body}`);
      channels.push("line");
    } catch (err) {
      console.error("ส่ง LINE ไม่สำเร็จ:", err.message);
      status = "line_failed";
    }
  }

  const inserted = await query(
    `INSERT INTO notifications (user_id, type, title, body, channels, status)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [userId, type, title, body, channels.join("+"), status],
  );
  return inserted.rows[0];
}

export async function notifyReservationReady(reservation, bookTitle) {
  const body = `หนังสือ "${bookTitle}" ที่คุณจองไว้พร้อมให้มารับแล้ว กรุณามารับภายใน ${config.holdDays} วัน นับจากวันนี้`;
  const notification = await notifyUser({
    userId: reservation.user_id,
    type: "reservation_ready",
    title: "หนังสือที่จองไว้พร้อมให้รับแล้ว",
    body,
  });
  await query("UPDATE reservations SET notified_at = now() WHERE id = $1", [reservation.id]);
  return notification;
}
