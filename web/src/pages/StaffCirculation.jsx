import { useEffect, useState } from "react";
import { api } from "../api.js";
import ScannerInput from "../components/ScannerInput.jsx";
import { Toast, useToast } from "../components/Toast.jsx";
import { RES_STATUS, baht, formatDate, formatDateTime, normalizeIsbn } from "../labels.js";

const LOAN_TABS = [
  { key: "active", label: "กำลังยืม" },
  { key: "overdue", label: "เลยกำหนด" },
  { key: "returned", label: "คืนแล้ว" },
  { key: "all", label: "ทั้งหมด" },
];

export default function StaffCirculation() {
  const { toast, ok, error } = useToast();
  const [members, setMembers] = useState([]);
  const [picked, setPicked] = useState(null);
  const [memberId, setMemberId] = useState("");
  const [loanStatus, setLoanStatus] = useState("active");
  const [loanQuery, setLoanQuery] = useState("");
  const [loans, setLoans] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [fineStatus, setFineStatus] = useState("unpaid");
  const [fines, setFines] = useState([]);
  const [busyKey, setBusyKey] = useState("");

  async function loadMembers() {
    try {
      setMembers(await api("/api/reports/members"));
    } catch (err) {
      error(err);
    }
  }

  async function loadLoans(status = loanStatus, q = loanQuery) {
    try {
      const params = new URLSearchParams({ status });
      if (q.trim()) params.set("q", q.trim());
      setLoans(await api(`/api/loans?${params.toString()}`));
    } catch (err) {
      error(err);
    }
  }

  async function loadReservations() {
    try {
      setReservations(await api("/api/reservations?status=active"));
    } catch (err) {
      error(err);
    }
  }

  async function loadFines(status = fineStatus) {
    try {
      setFines(await api(`/api/fines?status=${status}`));
    } catch (err) {
      error(err);
    }
  }

  useEffect(() => {
    loadMembers();
    loadReservations();
  }, []);

  useEffect(() => {
    loadLoans(loanStatus, loanQuery);
  }, [loanStatus]);

  useEffect(() => {
    loadFines(fineStatus);
  }, [fineStatus]);

  async function refreshAll() {
    await Promise.all([loadMembers(), loadLoans(), loadReservations(), loadFines()]);
  }

  async function lookupIsbn(code) {
    const isbn = normalizeIsbn(code);
    try {
      const list = await api(`/api/books?isbn=${encodeURIComponent(isbn)}`);
      if (!list.length) {
        setPicked(null);
        error(`ไม่พบหนังสือที่มี ISBN ${code}`);
        return;
      }
      setPicked(list[0]);
    } catch (err) {
      error(err);
    }
  }

  async function borrowAtDesk() {
    if (!memberId) {
      error("กรุณาเลือกสมาชิกที่จะยืมก่อน");
      return;
    }
    if (!picked) {
      error("กรุณาสแกนหรือค้นหา ISBN ของหนังสือก่อน");
      return;
    }
    setBusyKey("borrow");
    try {
      const loan = await api("/api/loans", { method: "POST", body: { bookId: picked.id, userId: Number(memberId) } });
      ok(`ให้ ${loan.userName} ยืม "${loan.bookTitle}" แล้ว กำหนดคืน ${formatDate(loan.dueDate)}`);
      setPicked(null);
      await refreshAll();
    } catch (err) {
      error(err);
    } finally {
      setBusyKey("");
    }
  }

  async function returnLoan(loan) {
    if (!confirm(`รับคืน "${loan.bookTitle}" จาก ${loan.userName} ใช่ไหม?`)) return;
    setBusyKey(`loan-${loan.id}`);
    try {
      const r = await api(`/api/loans/${loan.id}/return`, { method: "POST" });
      const extra = r.promotedReservation ? " · แจ้งเตือนผู้จองคิวถัดไปแล้ว" : "";
      if (r.fine > 0) ok(`รับคืนแล้ว เลยกำหนด ${r.daysLate} วัน ค่าปรับ ${baht(r.fine)} บาท${extra}`);
      else ok(`รับคืนแล้ว (ไม่เลยกำหนด)${extra}`);
      await refreshAll();
    } catch (err) {
      error(err);
    } finally {
      setBusyKey("");
    }
  }

  async function renewLoan(loan) {
    setBusyKey(`loan-${loan.id}`);
    try {
      const updated = await api(`/api/loans/${loan.id}/renew`, { method: "POST" });
      ok(`ต่ออายุให้ ${loan.userName} แล้ว กำหนดคืนใหม่ ${formatDate(updated.dueDate)}`);
      await loadLoans();
    } catch (err) {
      error(err);
    } finally {
      setBusyKey("");
    }
  }

  async function payFine(fine) {
    if (!confirm(`รับชำระค่าปรับ ${baht(fine.amount)} บาท จาก ${fine.userName} ใช่ไหม?`)) return;
    setBusyKey(`fine-${fine.id}`);
    try {
      await api(`/api/fines/${fine.id}/pay`, { method: "POST" });
      ok(`รับชำระค่าปรับของ ${fine.userName} แล้ว ${baht(fine.amount)} บาท`);
      await Promise.all([loadFines(), loadMembers()]);
    } catch (err) {
      error(err);
    } finally {
      setBusyKey("");
    }
  }

  async function cancelReservation(r) {
    if (!confirm(`ยกเลิกรายการจอง "${r.bookTitle}" ของ ${r.userName} ใช่ไหม?`)) return;
    setBusyKey(`res-${r.id}`);
    try {
      const res = await api(`/api/reservations/${r.id}`, { method: "DELETE" });
      ok(`ยกเลิกรายการจองแล้ว${res.promoted ? " · แจ้งเตือนผู้จองคิวถัดไปแล้ว" : ""}`);
      await Promise.all([loadReservations(), loadMembers()]);
    } catch (err) {
      error(err);
    } finally {
      setBusyKey("");
    }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>งานยืม-คืน</h1>
          <p>สแกน ISBN เพื่อให้ยืม รับคืน ต่ออายุ ดูแลการจอง และรับชำระค่าปรับ</p>
        </div>
      </div>

      <div className="card">
        <h2>ให้ยืมหนังสือ (เคาน์เตอร์)</h2>
        <ScannerInput onScan={lookupIsbn} placeholder="ยิงบาร์โค้ด ISBN ของหนังสือที่ต้องการให้ยืม แล้วกด Enter" />
        {picked && (
          <div className="picked">
            <div>
              <strong>{picked.title}</strong>
              <div className="small muted">ISBN {picked.isbn} · ชั้น {picked.shelf || "-"} · ว่าง {picked.availableCopies}/{picked.totalCopies} เล่ม{picked.readyHolds > 0 ? ` (จองไว้ ${picked.readyHolds} เล่ม)` : ""}</div>
            </div>
            <span className={`badge ${picked.freeToBorrow > 0 ? "" : "red"}`}>
              {picked.freeToBorrow > 0 ? "พร้อมให้ยืม" : picked.readyHolds > 0 ? "ติดจอง" : "ไม่มีเล่มว่าง"}
            </span>
          </div>
        )}
        <div className="toolbar" style={{ marginTop: 12, marginBottom: 0 }}>
          <select className="input" value={memberId} onChange={(e) => setMemberId(e.target.value)} aria-label="เลือกสมาชิก">
            <option value="">-- เลือกสมาชิกผู้ยืม --</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.email}){m.active === false ? " · ถูกระงับ" : ""}{m.activeLoans > 0 ? ` · กำลังยืม ${m.activeLoans} เล่ม` : ""}{m.unpaidFines > 0 ? " · มีค่าปรับค้าง" : ""}
              </option>
            ))}
          </select>
          <button className="btn" disabled={busyKey === "borrow" || !picked || !memberId} onClick={borrowAtDesk}>
            {busyKey === "borrow" ? "กำลังบันทึก..." : "ยืนยันการยืม"}
          </button>
        </div>
      </div>

      <div className="card">
        <h2>รายการยืม</h2>
        <div className="tabs">
          {LOAN_TABS.map((t) => (
            <button key={t.key} className={`tab ${loanStatus === t.key ? "active" : ""}`} onClick={() => setLoanStatus(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            loadLoans();
          }}
        >
          <input
            className="input"
            placeholder="ค้นหาชื่อผู้ยืม / อีเมล / ชื่อหนังสือ / ISBN"
            value={loanQuery}
            onChange={(e) => setLoanQuery(e.target.value)}
          />
          <button className="btn btn-secondary" type="submit">ค้นหา</button>
        </form>
        {loans.length === 0 ? (
          <p className="empty">ไม่มีรายการ</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ผู้ยืม</th>
                  <th>หนังสือ</th>
                  <th>วันที่ยืม</th>
                  <th>กำหนดคืน</th>
                  <th>สถานะ</th>
                  <th>ค่าปรับ</th>
                  <th>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {loans.map((l) => (
                  <tr key={l.id}>
                    <td>
                      {l.userName}
                      <div className="small">{l.userEmail}</div>
                    </td>
                    <td>
                      {l.bookTitle}
                      <div className="small">ISBN {l.isbn}</div>
                    </td>
                    <td>{formatDate(l.borrowedAt)}</td>
                    <td>{formatDate(l.dueDate)}</td>
                    <td>
                      {!l.active ? (
                        <>
                          <span className="badge gray">คืนแล้ว</span>
                          <div className="small">{formatDateTime(l.returnedAt)}</div>
                        </>
                      ) : l.overdueDays > 0 ? (
                        <>
                          <span className="badge red">เลยกำหนด {l.overdueDays} วัน</span>
                          <div className="small">ประมาณ {baht(l.estimatedFine)} บาท</div>
                        </>
                      ) : (
                        <span className="badge">กำลังยืม</span>
                      )}
                      {l.renewCount > 0 && <div className="small">ต่ออายุแล้ว {l.renewCount} ครั้ง</div>}
                    </td>
                    <td>
                      {l.fine ? (
                        <>
                          {baht(l.fine.amount)} บาท{" "}
                          {l.fine.status === "unpaid" ? <span className="badge red">ค้างชำระ</span> : <span className="badge">ชำระแล้ว</span>}
                        </>
                      ) : (
                        <span className="muted">-</span>
                      )}
                    </td>
                    <td>
                      {l.active && (
                        <div className="btn-row">
                          <button
                            className="btn btn-secondary btn-sm"
                            disabled={busyKey === `loan-${l.id}` || l.overdueDays > 0}
                            title={l.overdueDays > 0 ? "เลยกำหนดแล้ว ต่ออายุไม่ได้" : "ขยายกำหนดคืนอีก 14 วัน"}
                            onClick={() => renewLoan(l)}
                          >
                            ต่ออายุ
                          </button>
                          <button
                            className="btn btn-sm"
                            disabled={busyKey === `loan-${l.id}`}
                            onClick={() => returnLoan(l)}
                          >
                            รับคืน
                          </button>
                        </div>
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
        <h2>การจองที่รอดำเนินการ ({reservations.length})</h2>
        {reservations.length === 0 ? (
          <p className="empty">ไม่มีรายการจอง</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ผู้จอง</th>
                  <th>หนังสือ</th>
                  <th>สถานะ</th>
                  <th>จองเมื่อ</th>
                  <th>แจ้งเตือนเมื่อ</th>
                  <th>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {reservations.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {r.userName}
                      <div className="small">{r.userEmail}</div>
                    </td>
                    <td>
                      {r.bookTitle}
                      <div className="small">ISBN {r.isbn}</div>
                    </td>
                    <td>
                      {r.status === "ready" ? (
                        <span className="badge">พร้อมรับ</span>
                      ) : (
                        <span className="badge blue">รอคิวที่ {r.position}</span>
                      )}
                    </td>
                    <td>{formatDateTime(r.createdAt)}</td>
                    <td>{r.notifiedAt ? formatDateTime(r.notifiedAt) : "-"}</td>
                    <td>
                      <button
                        className="btn btn-secondary btn-sm"
                        disabled={busyKey === `res-${r.id}`}
                        onClick={() => cancelReservation(r)}
                      >
                        ยกเลิกการจอง
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2>ค่าปรับ</h2>
        <div className="tabs">
          <button className={`tab ${fineStatus === "unpaid" ? "active" : ""}`} onClick={() => setFineStatus("unpaid")}>ค้างชำระ</button>
          <button className={`tab ${fineStatus === "all" ? "active" : ""}`} onClick={() => setFineStatus("all")}>ทั้งหมด</button>
        </div>
        {fines.length === 0 ? (
          <p className="empty">ไม่มีรายการค่าปรับ</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ผู้ยืม</th>
                  <th>หนังสือ</th>
                  <th>กำหนดคืน</th>
                  <th className="right">เลยกำหนด (วัน)</th>
                  <th className="right">จำนวนเงิน (บาท)</th>
                  <th>สถานะ</th>
                  <th>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {fines.map((f) => (
                  <tr key={f.id}>
                    <td>
                      {f.userName}
                      <div className="small">{f.userEmail}</div>
                    </td>
                    <td>{f.bookTitle}</td>
                    <td>{formatDate(f.dueDate)}</td>
                    <td className="right">{f.daysLate}</td>
                    <td className="right">{baht(f.amount)}</td>
                    <td>
                      {f.status === "unpaid" ? (
                        <span className="badge red">ค้างชำระ</span>
                      ) : (
                        <>
                          <span className="badge">ชำระแล้ว</span>
                          {f.paidAt && <div className="small">{formatDateTime(f.paidAt)}</div>}
                        </>
                      )}
                    </td>
                    <td>
                      {f.status === "unpaid" && (
                        <button
                          className="btn btn-sm"
                          disabled={busyKey === `fine-${f.id}`}
                          onClick={() => payFine(f)}
                        >
                          รับชำระค่าปรับ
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

      <Toast toast={toast} />
    </div>
  );
}
