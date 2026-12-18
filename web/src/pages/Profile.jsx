import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { Toast, useToast } from "../components/Toast.jsx";
import { CHANNEL_LABEL, RES_STATUS, baht, formatDate, formatDateTime } from "../labels.js";

export default function Profile() {
  const { user, refreshUser } = useAuth();
  const { toast, ok, error } = useToast();
  const [loans, setLoans] = useState({ active: [], history: [] });
  const [fines, setFines] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [form, setForm] = useState({ name: user.name, phone: user.phone || "", lineUserId: user.lineUserId || "" });
  const [busyKey, setBusyKey] = useState("");

  async function load() {
    try {
      const [l, f, r, n] = await Promise.all([
        api("/api/loans/me"),
        api("/api/fines/me"),
        api("/api/reservations/me"),
        api("/api/notifications/me"),
      ]);
      setLoans(l);
      setFines(f);
      setReservations(r);
      setNotifications(n);
    } catch (err) {
      error(err);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const unread = notifications.filter((n) => !n.readAt).length;
  const unpaidTotal = fines.filter((f) => f.status === "unpaid").reduce((s, f) => s + f.amount, 0);

  async function withBusy(key, fn) {
    setBusyKey(key);
    try {
      await fn();
    } catch (err) {
      error(err);
    } finally {
      setBusyKey("");
    }
  }

  function saveProfile(e) {
    e.preventDefault();
    return withBusy("profile", async () => {
      await api("/api/auth/me", { method: "PATCH", body: form });
      await refreshUser();
      ok("บันทึกข้อมูลส่วนตัวแล้ว");
    });
  }

  function renew(loan) {
    return withBusy(`loan-${loan.id}`, async () => {
      const updated = await api(`/api/loans/${loan.id}/renew`, { method: "POST" });
      ok(`ต่ออายุแล้ว กำหนดคืนใหม่ ${formatDate(updated.dueDate)}`);
      await load();
    });
  }

  function returnLoan(loan) {
    if (!confirm(`คืนหนังสือ "${loan.bookTitle}" ใช่ไหม?`)) return;
    return withBusy(`loan-${loan.id}`, async () => {
      const res = await api(`/api/loans/${loan.id}/return`, { method: "POST" });
      if (res.fine > 0) ok(`คืนหนังสือแล้ว เลยกำหนด ${res.daysLate} วัน ค่าปรับ ${baht(res.fine)} บาท (กรุณาชำระกับบรรณารักษ์)`);
      else ok("คืนหนังสือแล้ว (ไม่เลยกำหนด)");
      await load();
    });
  }

  function cancelReservation(r) {
    if (!confirm(`ยกเลิกการจอง "${r.bookTitle}" ใช่ไหม?`)) return;
    return withBusy(`res-${r.id}`, async () => {
      await api(`/api/reservations/${r.id}`, { method: "DELETE" });
      ok("ยกเลิกการจองแล้ว");
      await load();
    });
  }

  function markAllRead() {
    return withBusy("read", async () => {
      await api("/api/notifications/read-all", { method: "POST" });
      await load();
    });
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>โปรไฟล์ของฉัน</h1>
          <p>จัดการข้อมูลส่วนตัว ดูการยืม การจอง ค่าปรับ และการแจ้งเตือน</p>
        </div>
      </div>

      {unpaidTotal > 0 && (
        <div className="alert warn">
          คุณมีค่าปรับค้างชำระ {baht(unpaidTotal)} บาท กรุณาชำระกับบรรณารักษ์ ระบบจะยังไม่ให้ยืมหนังสือเล่มใหม่จนกว่าจะชำระครบ
        </div>
      )}

      <div className="card">
        <h2>ข้อมูลส่วนตัว</h2>
        <form onSubmit={saveProfile}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="p-name">ชื่อ-นามสกุล</label>
              <input id="p-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </div>
            <div className="field">
              <label htmlFor="p-email">อีเมล</label>
              <input id="p-email" className="input" value={user.email} disabled />
            </div>
            <div className="field">
              <label htmlFor="p-phone">เบอร์โทรศัพท์</label>
              <input id="p-phone" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="p-line">LINE User ID (สำหรับรับแจ้งเตือนผ่าน LINE)</label>
              <input id="p-line" className="input" value={form.lineUserId} onChange={(e) => setForm({ ...form, lineUserId: e.target.value })} placeholder="เช่น U1234abcd..." />
            </div>
            <div className="field">
              <button className="btn" type="submit" disabled={busyKey === "profile"}>
                {busyKey === "profile" ? "กำลังบันทึก..." : "บันทึกข้อมูล"}
              </button>
            </div>
          </div>
        </form>
      </div>

      <div className="card">
        <h2>การยืมปัจจุบัน ({loans.active.length})</h2>
        {loans.active.length === 0 ? (
          <p className="empty">ยังไม่มีรายการยืม</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ชื่อหนังสือ</th>
                  <th>วันที่ยืม</th>
                  <th>กำหนดคืน</th>
                  <th>สถานะ</th>
                  <th>ต่ออายุแล้ว</th>
                  <th>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {loans.active.map((l) => (
                  <tr key={l.id}>
                    <td>
                      {l.bookTitle}
                      <div className="small">ISBN {l.isbn}</div>
                    </td>
                    <td>{formatDate(l.borrowedAt)}</td>
                    <td>{formatDate(l.dueDate)}</td>
                    <td>
                      {l.overdueDays > 0 ? (
                        <span className="badge red">เลยกำหนด {l.overdueDays} วัน</span>
                      ) : (
                        <span className="badge">กำลังยืม</span>
                      )}
                      {l.overdueDays > 0 && (
                        <div className="small">ค่าปรับประมาณ {baht(l.estimatedFine)} บาท</div>
                      )}
                    </td>
                    <td>{l.renewCount} ครั้ง</td>
                    <td>
                      <div className="btn-row">
                        <button
                          className="btn btn-secondary btn-sm"
                          disabled={busyKey === `loan-${l.id}` || l.overdueDays > 0}
                          title={l.overdueDays > 0 ? "เลยกำหนดแล้ว ต่ออายุไม่ได้" : "ขยายกำหนดคืนอีก 14 วัน"}
                          onClick={() => renew(l)}
                        >
                          ต่ออายุ
                        </button>
                        <button
                          className="btn btn-sm"
                          disabled={busyKey === `loan-${l.id}`}
                          onClick={() => returnLoan(l)}
                        >
                          คืนหนังสือ
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2>การจองของฉัน ({reservations.filter((r) => r.status === "waiting" || r.status === "ready").length} รายการที่ใช้งานอยู่)</h2>
        {reservations.length === 0 ? (
          <p className="empty">ยังไม่มีรายการจอง</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ชื่อหนังสือ</th>
                  <th>สถานะ</th>
                  <th>วันที่จอง</th>
                  <th>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {reservations.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {r.bookTitle}
                      <div className="small">ISBN {r.isbn}</div>
                    </td>
                    <td>
                      {r.status === "ready" ? (
                        <span className="badge">พร้อมรับแล้ว</span>
                      ) : r.status === "waiting" ? (
                        <span className="badge blue">รอคิวที่ {r.position}</span>
                      ) : (
                        <span className="badge gray">{RES_STATUS[r.status] || r.status}</span>
                      )}
                      {r.status === "ready" && r.readyAt && (
                        <div className="small">แจ้งเมื่อ {formatDateTime(r.notifiedAt || r.readyAt)}</div>
                      )}
                    </td>
                    <td>{formatDateTime(r.createdAt)}</td>
                    <td>
                      {(r.status === "waiting" || r.status === "ready") && (
                        <button
                          className="btn btn-secondary btn-sm"
                          disabled={busyKey === `res-${r.id}`}
                          onClick={() => cancelReservation(r)}
                        >
                          ยกเลิกการจอง
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2>ค่าปรับของฉัน</h2>
        {fines.length === 0 ? (
          <p className="empty">ไม่มีประวัติค่าปรับ</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ชื่อหนังสือ</th>
                  <th>เลยกำหนด (วัน)</th>
                  <th>จำนวนเงิน (บาท)</th>
                  <th>สถานะ</th>
                  <th>วันที่ชำระ</th>
                </tr>
              </thead>
              <tbody>
                {fines.map((f) => (
                  <tr key={f.id}>
                    <td>{f.bookTitle}</td>
                    <td>{f.daysLate}</td>
                    <td>{baht(f.amount)}</td>
                    <td>
                      {f.status === "unpaid"
                        ? <span className="badge red">ค้างชำระ</span>
                        : <span className="badge">ชำระแล้ว</span>}
                    </td>
                    <td>{f.paidAt ? formatDateTime(f.paidAt) : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2>ประวัติการยืม ({loans.history.length})</h2>
        {loans.history.length === 0 ? (
          <p className="empty">ยังไม่มีประวัติการยืมที่คืนแล้ว</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ชื่อหนังสือ</th>
                  <th>วันที่ยืม</th>
                  <th>กำหนดคืน</th>
                  <th>วันที่คืน</th>
                  <th>ค่าปรับ</th>
                </tr>
              </thead>
              <tbody>
                {loans.history.map((l) => (
                  <tr key={l.id}>
                    <td>
                      {l.bookTitle}
                      <div className="small">ISBN {l.isbn}</div>
                    </td>
                    <td>{formatDate(l.borrowedAt)}</td>
                    <td>{formatDate(l.dueDate)}</td>
                    <td>{formatDate(l.returnedAt)}</td>
                    <td>
                      {l.fine ? (
                        <>
                          {baht(l.fine.amount)} บาท{" "}
                          {l.fine.status === "unpaid"
                            ? <span className="badge red">ค้างชำระ</span>
                            : <span className="badge">ชำระแล้ว</span>}
                        </>
                      ) : (
                        <span className="muted">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="page-head" style={{ marginBottom: 6 }}>
          <h2 style={{ margin: 0 }}>การแจ้งเตือน {unread > 0 && <span className="badge amber">ยังไม่อ่าน {unread}</span>}</h2>
          {unread > 0 && (
            <button className="btn btn-secondary btn-sm" disabled={busyKey === "read"} onClick={markAllRead}>
              อ่านทั้งหมดแล้ว
            </button>
          )}
        </div>
        {notifications.length === 0 ? (
          <p className="empty">ยังไม่มีการแจ้งเตือน</p>
        ) : (
          <ul className="notif-list">
            {notifications.map((n) => (
              <li key={n.id}>
                <div className="title">
                  {!n.readAt && <span className="unread-dot" aria-label="ยังไม่อ่าน" />}
                  {n.title}
                </div>
                <div>{n.body}</div>
                <div className="meta">
                  {formatDateTime(n.createdAt)} · ช่องทาง: {n.channels.map((c) => CHANNEL_LABEL[c] || c).join(", ")}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Toast toast={toast} />
    </div>
  );
}
