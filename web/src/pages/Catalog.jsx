import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import ScannerInput from "../components/ScannerInput.jsx";
import BookDetailModal from "../components/BookDetailModal.jsx";
import { Toast, useToast } from "../components/Toast.jsx";
import { baht, formatDate, normalizeIsbn } from "../labels.js";

export default function Catalog() {
  const { toast, ok, error } = useToast();
  const [books, setBooks] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [fines, setFines] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [selectedId, setSelectedId] = useState(null);

  async function load() {
    try {
      const [b, r, f] = await Promise.all([api("/api/books"), api("/api/reservations/me"), api("/api/fines/me")]);
      setBooks(b);
      setReservations(r);
      setFines(f);
    } catch (err) {
      error(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const categories = useMemo(
    () => [...new Set(books.map((b) => b.category).filter(Boolean))].sort(),
    [books],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qIsbn = normalizeIsbn(q);
    return books.filter((b) => {
      if (category && b.category !== category) return false;
      if (onlyAvailable && b.freeToBorrow <= 0) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q) ||
        (b.ddc || "").toLowerCase().includes(q) ||
        (b.callNumber || "").toLowerCase().includes(q) ||
        (qIsbn && b.isbn.includes(qIsbn))
      );
    });
  }, [books, query, category, onlyAvailable]);

  const unpaidTotal = fines.filter((f) => f.status === "unpaid").reduce((s, f) => s + f.amount, 0);
  const selected = books.find((b) => b.id === selectedId) || null;

  function activeReservation(bookId) {
    return reservations.find((r) => r.bookId === bookId && (r.status === "waiting" || r.status === "ready"));
  }

  async function act(book, fn) {
    setBusyId(book.id);
    try {
      await fn();
      await load();
    } catch (err) {
      error(err);
    } finally {
      setBusyId(null);
    }
  }

  function borrow(book) {
    return act(book, async () => {
      const loan = await api("/api/loans", { method: "POST", body: { bookId: book.id } });
      ok(`ยืม "${book.title}" สำเร็จ กำหนดคืน ${formatDate(loan.dueDate)}`);
      setSelectedId(null);
    });
  }

  function reserve(book) {
    return act(book, async () => {
      const r = await api("/api/reservations", { method: "POST", body: { bookId: book.id } });
      ok(`จอง "${book.title}" สำเร็จ อยู่ในคิวที่ ${r.position}`);
      setSelectedId(null);
    });
  }

  function cancelReservation(book, res) {
    return act(book, async () => {
      await api(`/api/reservations/${res.id}`, { method: "DELETE" });
      ok(`ยกเลิกการจอง "${book.title}" แล้ว`);
    });
  }

  function onScan(code) {
    const isbn = normalizeIsbn(code);
    setQuery(isbn);
    const found = books.find((b) => b.isbn === isbn);
    if (found) ok(`พบหนังสือ: ${found.title}${found.freeToBorrow > 0 ? " (มีเล่มว่าง)" : " (ไม่มีเล่มว่าง)"}`);
    else error(`ไม่พบหนังสือที่มี ISBN ${code}`);
  }

  function renderAction(book) {
    const busy = busyId === book.id;
    const res = activeReservation(book.id);
    if (res?.status === "ready") {
      return (
        <button className="btn" disabled={busy} onClick={() => borrow(book)}>
          รับหนังสือที่จองไว้
        </button>
      );
    }
    if (res?.status === "waiting") {
      return (
        <div className="waiting-note">
          จองไว้แล้ว · อยู่ในคิวที่ {res.position}
          <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => cancelReservation(book, res)}>
            ยกเลิกการจอง
          </button>
        </div>
      );
    }
    if (book.freeToBorrow > 0) {
      return (
        <button className="btn" disabled={busy} onClick={() => borrow(book)}>
          ยืมหนังสือ
        </button>
      );
    }
    return (
      <button className="btn btn-outline" disabled={busy} onClick={() => reserve(book)}>
        จองหนังสือ (รอคิว)
      </button>
    );
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>ค้นหาหนังสือ</h1>
          <p>ค้นหาจากชื่อ ผู้แต่ง หมวดหมู่ดิวอี้ เลขเรียกหนังสือ หรือ ISBN แล้วกดยืมหรือจองได้ทันที</p>
        </div>
      </div>

      {unpaidTotal > 0 && (
        <div className="alert warn">
          คุณมีค่าปรับค้างชำระ {baht(unpaidTotal)} บาท กรุณาชำระค่าปรับกับบรรณารักษ์ก่อนยืมหนังสือเล่มต่อไป
        </div>
      )}

      <div className="card">
        <div className="toolbar" style={{ marginBottom: 10 }}>
          <ScannerInput onScan={onScan} placeholder="ยิงบาร์โค้ด ISBN (USB Scanner) หรือพิมพ์เลข ISBN แล้วกด Enter" />
        </div>
        <div className="toolbar" style={{ marginBottom: 0 }}>
          <input
            className="input"
            placeholder="ค้นหาชื่อหนังสือ / ผู้แต่ง / หมวดหมู่ / เลขเรียกหนังสือ / ISBN"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select className="input" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="หมวดหมู่">
            <option value="">ทุกหมวดหมู่</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <label className="check">
            <input type="checkbox" checked={onlyAvailable} onChange={(e) => setOnlyAvailable(e.target.checked)} />
            เฉพาะที่มีเล่มว่าง
          </label>
        </div>
      </div>

      {loading ? (
        <div className="page-loading">กำลังโหลดรายการหนังสือ...</div>
      ) : filtered.length === 0 ? (
        <div className="card"><p className="empty">ไม่พบหนังสือที่ตรงกับเงื่อนไขการค้นหา</p></div>
      ) : (
        <div className="book-grid">
          {filtered.map((b) => {
            const free = b.freeToBorrow;
            const badge = free > 0
              ? <span className="badge">ว่าง {free}/{b.totalCopies} เล่ม</span>
              : b.readyHolds > 0 && b.availableCopies > 0
                ? <span className="badge amber">รอผู้จองมารับ</span>
                : <span className="badge red">ไม่มีเล่มว่าง</span>;
            return (
              <article
                className="book-card clickable"
                key={b.id}
                onClick={(e) => {
                  if (e.target.closest("button, a, input, select, label")) return;
                  setSelectedId(b.id);
                }}
              >
                <div className="book-main">
                  <div className="book-cover">
                    {b.coverUrl ? (
                      <img src={b.coverUrl} alt={`ภาพหน้าปก ${b.title}`} loading="lazy" />
                    ) : (
                      <div className="book-cover-fallback" aria-hidden="true">📖</div>
                    )}
                  </div>
                  <div className="book-info">
                    <div className="book-top">
                      <h3>{b.title}</h3>
                      {badge}
                    </div>
                    <p className="muted small" style={{ margin: "4px 0 0" }}>{b.author || "ไม่ระบุผู้แต่ง"}</p>
                    <div className="chips">
                      {b.callNumber && <span className="chip">เลขเรียก {b.callNumber}</span>}
                      {b.category && <span className="chip">{b.category}</span>}
                      {b.ddc && !b.callNumber && <span className="chip">เลขหมู่ {b.ddc}</span>}
                      {b.shelf && <span className="chip">ชั้น {b.shelf}</span>}
                      {b.waitingCount > 0 && <span className="chip">รอคิว {b.waitingCount} คน</span>}
                    </div>
                    <p className="isbn">ISBN {b.isbn}</p>
                    <p className="muted small" style={{ margin: 0 }}>
                      คงเหลือ {b.availableCopies}/{b.totalCopies} เล่ม
                      {b.readyHolds > 0 ? ` · ถูกจองไว้ ${b.readyHolds} เล่ม` : ""}
                    </p>
                  </div>
                </div>
                <div className="actions">
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => setSelectedId(b.id)}>
                    รายละเอียด
                  </button>
                  {renderAction(b)}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {selected && (
        <BookDetailModal book={selected} onClose={() => setSelectedId(null)}>
          {renderAction(selected)}
        </BookDetailModal>
      )}
      <Toast toast={toast} />
    </div>
  );
}
