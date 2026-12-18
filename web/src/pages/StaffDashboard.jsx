import { useEffect, useState } from "react";
import { api, downloadReport } from "../api.js";
import { Toast, useToast } from "../components/Toast.jsx";
import { baht, formatDate, formatDateTime } from "../labels.js";

export default function StaffDashboard() {
  const { toast, ok, error } = useToast();
  const [summary, setSummary] = useState(null);
  const [overdue, setOverdue] = useState([]);
  const [popular, setPopular] = useState([]);
  const [stock, setStock] = useState([]);
  const [neverBorrowed, setNeverBorrowed] = useState([]);
  const [finesMonthly, setFinesMonthly] = useState([]);
  const [members, setMembers] = useState([]);
  const [memberId, setMemberId] = useState("");
  const [memberReport, setMemberReport] = useState(null);
  const [busy, setBusy] = useState("");

  async function load() {
    try {
      const [s, o, p, st, nb, fm, m] = await Promise.all([
        api("/api/reports/summary"),
        api("/api/reports/overdue"),
        api("/api/reports/popular?limit=10"),
        api("/api/reports/stock"),
        api("/api/reports/never-borrowed"),
        api("/api/reports/fines-monthly"),
        api("/api/reports/members"),
      ]);
      setSummary(s);
      setOverdue(o);
      setPopular(p);
      setStock(st);
      setNeverBorrowed(nb);
      setFinesMonthly(fm);
      setMembers(m);
    } catch (err) {
      error(err);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function runWorker() {
    setBusy("worker");
    try {
      const r = await api("/api/notifications/run", { method: "POST" });
      ok(`ตรวจสอบแล้ว: แจ้งเตือนใกล้ครบกำหนด ${r.dueSoon} รายการ · แจ้งเตือนเกินกำหนด ${r.overdueReminded} รายการ · เล่มจองหมดเวลา ${r.expiredHolds} รายการ · แจ้งคิวถัดไป ${r.readyNotified} รายการ`);
      await load();
    } catch (err) {
      error(err);
    } finally {
      setBusy("");
    }
  }

  async function dl(path, name) {
    try {
      await downloadReport(path, name);
    } catch (err) {
      error(err);
    }
  }

  async function loadMemberReport(id) {
    setMemberId(id);
    if (!id) {
      setMemberReport(null);
      return;
    }
    setBusy("member");
    try {
      setMemberReport(await api(`/api/reports/member/${id}`));
    } catch (err) {
      error(err);
    } finally {
      setBusy("");
    }
  }

  if (!summary) {
    return <div className="page-loading">กำลังโหลดแดชบอร์ด...</div>;
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>แดชบอร์ดบรรณารักษ์</h1>
          <p>ภาพรวมของห้องสมุด หนังสือค้างส่ง หนังสือยอดนิยม และประวัติการยืมรายบุคคล</p>
        </div>
        <button className="btn btn-secondary" disabled={busy === "worker"} onClick={runWorker}>
          {busy === "worker" ? "กำลังตรวจสอบ..." : "ตรวจสอบและส่งแจ้งเตือนตอนนี้"}
        </button>
      </div>

      <div className="stat-grid">
        <div className="stat"><span className="stat-icon" aria-hidden="true">📚</span><div className="label">จำนวนชื่อเรื่อง</div><div className="value">{summary.books.titles}</div></div>
        <div className="stat"><span className="stat-icon" aria-hidden="true">📦</span><div className="label">เล่มในคลังทั้งหมด</div><div className="value">{summary.books.totalCopies}</div></div>
        <div className="stat green"><span className="stat-icon" aria-hidden="true">✅</span><div className="label">เล่มว่างบนชั้น</div><div className="value">{summary.books.availableCopies}</div></div>
        <div className="stat violet"><span className="stat-icon" aria-hidden="true">🔄</span><div className="label">กำลังถูกยืม</div><div className="value">{summary.loans.active}</div></div>
        <div className={`stat ${summary.loans.overdue > 0 ? "danger" : "green"}`}><span className="stat-icon" aria-hidden="true">⏰</span><div className="label">ค้างส่ง (เลยกำหนด)</div><div className="value">{summary.loans.overdue}</div></div>
        <div className="stat teal"><span className="stat-icon" aria-hidden="true">👥</span><div className="label">สมาชิก</div><div className="value">{summary.members}</div></div>
        <div className="stat amber"><span className="stat-icon" aria-hidden="true">⏳</span><div className="label">รอคิวจอง</div><div className="value">{summary.reservations.waiting}</div></div>
        <div className="stat teal"><span className="stat-icon" aria-hidden="true">🔔</span><div className="label">จองพร้อมรับ</div><div className="value">{summary.reservations.ready}</div></div>
        <div className={`stat ${summary.fines.unpaidAmount > 0 ? "amber" : "green"}`}><span className="stat-icon" aria-hidden="true">💰</span><div className="label">ค่าปรับค้างชำระ ({summary.fines.unpaidCount} รายการ)</div><div className="value">{baht(summary.fines.unpaidAmount)}</div></div>
      </div>

      <div className="card">
        <div className="page-head" style={{ marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>รายการค้างส่ง ({overdue.length})</h2>
          <div className="btn-row">
            <button className="btn btn-secondary btn-sm" onClick={() => dl("/api/reports/overdue?format=csv", "overdue-report.csv")}>ส่งออก CSV</button>
            <button className="btn btn-secondary btn-sm" onClick={() => dl("/api/reports/overdue?format=pdf", "overdue-report.pdf")}>ส่งออก PDF</button>
          </div>
        </div>
        {overdue.length === 0 ? (
          <p className="empty">ไม่มีหนังสือค้างส่ง</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ผู้ยืม</th>
                  <th>หนังสือ</th>
                  <th>กำหนดคืน</th>
                  <th>เลยกำหนด (วัน)</th>
                  <th>ค่าปรับประมาณ (บาท)</th>
                </tr>
              </thead>
              <tbody>
                {overdue.map((r) => (
                  <tr key={r.loanId}>
                    <td>
                      {r.userName}
                      <div className="small">{r.userEmail}</div>
                    </td>
                    <td>
                      {r.bookTitle}
                      <div className="small">ISBN {r.isbn}</div>
                    </td>
                    <td>{formatDate(r.dueDate)}</td>
                    <td><span className="badge red">{r.daysLate} วัน</span></td>
                    <td className="right">{baht(r.estimatedFine)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="page-head" style={{ marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>หนังสือยอดนิยม 10 อันดับ</h2>
          <div className="btn-row">
            <button className="btn btn-secondary btn-sm" onClick={() => dl("/api/reports/popular?limit=10&format=csv", "popular-books.csv")}>ส่งออก CSV</button>
            <button className="btn btn-secondary btn-sm" onClick={() => dl("/api/reports/popular?limit=10&format=pdf", "popular-books.pdf")}>ส่งออก PDF</button>
          </div>
        </div>
        {popular.length === 0 ? (
          <p className="empty">ยังไม่มีข้อมูลการยืม</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>อันดับ</th>
                  <th>ชื่อหนังสือ</th>
                  <th>ISBN</th>
                  <th>เลขเรียกหนังสือ</th>
                  <th>หมวดหมู่</th>
                  <th className="right">จำนวนครั้งที่ยืม</th>
                </tr>
              </thead>
              <tbody>
                {popular.map((r) => (
                  <tr key={r.rank}>
                    <td>{r.rank}</td>
                    <td>
                      {r.title}
                      <div className="small">{r.author || "ไม่ระบุผู้แต่ง"}</div>
                    </td>
                    <td>{r.isbn}</td>
                    <td>{r.callNumber || "-"}</td>
                    <td>{r.category || "-"}</td>
                    <td className="right">{r.borrowCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="page-head" style={{ marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>สต็อกคงเหลือรายชื่อเรื่อง ({stock.length})</h2>
          <div className="btn-row">
            <button className="btn btn-secondary btn-sm" onClick={() => dl("/api/reports/stock?format=csv", "stock-report.csv")}>ส่งออก CSV</button>
            <button className="btn btn-secondary btn-sm" onClick={() => dl("/api/reports/stock?format=pdf", "stock-report.pdf")}>ส่งออก PDF</button>
          </div>
        </div>
        {stock.length === 0 ? (
          <p className="empty">ยังไม่มีหนังสือในคลัง</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ชื่อหนังสือ</th>
                  <th>เลขเรียกหนังสือ</th>
                  <th className="right">ทั้งหมด</th>
                  <th className="right">คงเหลือ</th>
                  <th className="right">ถูกยืม</th>
                  <th className="right">จองไว้</th>
                  <th>สถานะ</th>
                </tr>
              </thead>
              <tbody>
                {stock.map((r) => (
                  <tr key={r.rank}>
                    <td>
                      {r.title}
                      <div className="small">ISBN {r.isbn}{r.shelf ? ` · ชั้น ${r.shelf}` : ""}</div>
                    </td>
                    <td>{r.callNumber || "-"}</td>
                    <td className="right">{r.totalCopies}</td>
                    <td className="right">{r.availableCopies}</td>
                    <td className="right">{r.onLoan}</td>
                    <td className="right">{r.held}</td>
                    <td>
                      {r.freeToBorrow > 0 ? (
                        <span className="badge">พร้อมยืม {r.freeToBorrow} เล่ม</span>
                      ) : r.held > 0 ? (
                        <span className="badge amber">รอผู้จองมารับ</span>
                      ) : (
                        <span className="badge red">ไม่มีเล่มว่าง</span>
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
        <div className="page-head" style={{ marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>หนังสือที่ไม่เคยถูกยืม ({neverBorrowed.length})</h2>
          <div className="btn-row">
            <button className="btn btn-secondary btn-sm" onClick={() => dl("/api/reports/never-borrowed?format=csv", "never-borrowed.csv")}>ส่งออก CSV</button>
            <button className="btn btn-secondary btn-sm" onClick={() => dl("/api/reports/never-borrowed?format=pdf", "never-borrowed.pdf")}>ส่งออก PDF</button>
          </div>
        </div>
        {neverBorrowed.length === 0 ? (
          <p className="empty">หนังสือทุกเล่มเคยถูกยืมแล้ว</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ชื่อหนังสือ</th>
                  <th>เลขเรียกหนังสือ</th>
                  <th>หมวดหมู่</th>
                  <th className="right">จำนวนเล่ม</th>
                  <th>วันที่เพิ่ม</th>
                </tr>
              </thead>
              <tbody>
                {neverBorrowed.map((r) => (
                  <tr key={r.rank}>
                    <td>
                      {r.title}
                      <div className="small">ISBN {r.isbn}{r.shelf ? ` · ชั้น ${r.shelf}` : ""}</div>
                    </td>
                    <td>{r.callNumber || "-"}</td>
                    <td>{r.category || "-"}</td>
                    <td className="right">{r.totalCopies}</td>
                    <td>{formatDate(r.addedDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="page-head" style={{ marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>ค่าปรับรายเดือน ({finesMonthly.length} เดือน)</h2>
          <div className="btn-row">
            <button className="btn btn-secondary btn-sm" onClick={() => dl("/api/reports/fines-monthly?format=csv", "fines-monthly.csv")}>ส่งออก CSV</button>
            <button className="btn btn-secondary btn-sm" onClick={() => dl("/api/reports/fines-monthly?format=pdf", "fines-monthly.pdf")}>ส่งออก PDF</button>
          </div>
        </div>
        {finesMonthly.length === 0 ? (
          <p className="empty">ยังไม่มีข้อมูลค่าปรับ</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>เดือน</th>
                  <th className="right">รายการ</th>
                  <th className="right">ชำระแล้ว (รายการ)</th>
                  <th className="right">ยอดชำระแล้ว (บาท)</th>
                  <th className="right">ค้างชำระ (รายการ)</th>
                  <th className="right">ยอดค้างชำระ (บาท)</th>
                  <th className="right">รวมค่าปรับ (บาท)</th>
                </tr>
              </thead>
              <tbody>
                {finesMonthly.map((r) => (
                  <tr key={r.month}>
                    <td>{r.month}</td>
                    <td className="right">{r.totalCount}</td>
                    <td className="right">{r.paidCount}</td>
                    <td className="right">{baht(r.paidAmount)}</td>
                    <td className="right">{r.unpaidCount}</td>
                    <td className="right">{baht(r.unpaidAmount)}</td>
                    <td className="right">{baht(r.totalAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2>ประวัติการยืมรายบุคคล</h2>
        <div className="toolbar">
          <select className="input" value={memberId} onChange={(e) => loadMemberReport(e.target.value)} aria-label="เลือกสมาชิก">
            <option value="">-- เลือกสมาชิก --</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>{m.name} ({m.email})</option>
            ))}
          </select>
          <button
            className="btn btn-secondary btn-sm"
            disabled={!memberId}
            onClick={() => dl(`/api/reports/member/${memberId}?format=csv`, `member-${memberId}-history.csv`)}
          >
            ส่งออก CSV
          </button>
          <button
            className="btn btn-secondary btn-sm"
            disabled={!memberId}
            onClick={() => dl(`/api/reports/member/${memberId}?format=pdf`, `member-${memberId}-history.pdf`)}
          >
            ส่งออก PDF
          </button>
        </div>

        {busy === "member" && <p className="empty">กำลังโหลดประวัติ...</p>}
        {memberReport && (
          <>
            <div className="alert info">
              <strong>{memberReport.member.name}</strong> ({memberReport.member.email}) · ยืมทั้งหมด {memberReport.summary.totalBorrowed} ครั้ง ·
              กำลังยืม {memberReport.summary.activeLoans} · ค้างส่ง {memberReport.summary.overdueLoans} ·
              ค่าปรับทั้งหมด {baht(memberReport.summary.totalFine)} บาท (ค้างชำระ {baht(memberReport.summary.unpaidFine)} บาท)
            </div>
            {memberReport.loans.length === 0 ? (
              <p className="empty">ยังไม่มีประวัติการยืม</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>หนังสือ</th>
                      <th>วันที่ยืม</th>
                      <th>กำหนดคืน</th>
                      <th>วันที่คืน</th>
                      <th>สถานะ</th>
                      <th className="right">ค่าปรับ (บาท)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {memberReport.loans.map((l) => (
                      <tr key={l.rank}>
                        <td>
                          {l.bookTitle}
                          <div className="small">ISBN {l.isbn}</div>
                        </td>
                        <td>{formatDate(l.borrowedDate)}</td>
                        <td>{formatDate(l.dueDate)}</td>
                        <td>{l.returnedDate === "-" ? "-" : formatDate(l.returnedDate)}</td>
                        <td>
                          {l.status === "overdue" ? (
                            <span className="badge red">เลยกำหนด</span>
                          ) : l.status === "active" ? (
                            <span className="badge blue">กำลังยืม</span>
                          ) : (
                            <span className="badge gray">คืนแล้ว</span>
                          )}
                        </td>
                        <td className="right">
                          {l.fineAmount == null ? "-" : `${baht(l.fineAmount)} ${l.fineStatus === "unpaid" ? "(ค้างชำระ)" : "(ชำระแล้ว)"}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      <div className="card">
        <h2>การยืมล่าสุด</h2>
        {summary.recent.length === 0 ? (
          <p className="empty">ยังไม่มีการยืม</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>หนังสือ</th>
                  <th>ผู้ยืม</th>
                  <th>วันที่ยืม</th>
                  <th>กำหนดคืน</th>
                  <th>สถานะ</th>
                </tr>
              </thead>
              <tbody>
                {summary.recent.map((r) => (
                  <tr key={r.id}>
                    <td>{r.bookTitle}</td>
                    <td>{r.userName}</td>
                    <td>{formatDate(r.borrowedDate)}</td>
                    <td>{formatDate(r.dueDate)}</td>
                    <td>{r.returnedDate ? <span className="badge gray">คืนแล้ว {formatDate(r.returnedDate)}</span> : <span className="badge blue">กำลังยืม</span>}</td>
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
