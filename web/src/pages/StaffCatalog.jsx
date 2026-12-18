import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import ScannerInput from "../components/ScannerInput.jsx";
import BookDetailModal from "../components/BookDetailModal.jsx";
import { Toast, useToast } from "../components/Toast.jsx";
import { normalizeIsbn } from "../labels.js";
import { DDC_CLASSES } from "../ddc.js";

const EMPTY = { isbn: "", title: "", author: "", category: "", ddc: "", callNumber: "", coverUrl: "", description: "", shelf: "", totalCopies: 1 };

// ย่อภาพหน้าปกฝั่งเบราว์เซอร์ก่อนอัปโหลด เพื่อให้ไฟล์เล็กลงและโหลดเร็ว
function resizeCover(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxW = 480;
      const maxH = 720;
      const scale = Math.min(1, maxW / img.width, maxH / img.height);
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("อ่านไฟล์ภาพไม่สำเร็จ"));
    };
    img.src = objectUrl;
  });
}

export default function StaffCatalog() {
  const { toast, ok, error } = useToast();
  const [books, setBooks] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [editId, setEditId] = useState(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [viewId, setViewId] = useState(null);

  async function load() {
    try {
      setBooks(await api("/api/books"));
    } catch (err) {
      error(err);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qIsbn = normalizeIsbn(q);
    if (!q) return books;
    return books.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        (b.category || "").toLowerCase().includes(q) ||
        (b.ddc || "").toLowerCase().includes(q) ||
        (b.callNumber || "").toLowerCase().includes(q) ||
        (b.shelf || "").toLowerCase().includes(q) ||
        (qIsbn && b.isbn.includes(qIsbn)),
    );
  }, [books, query]);

  // หมวดหมู่ใน dropdown เรียงตามรหัส 000–900 และเติมหมวดที่ไม่มีในรายการให้ด้วย
  const categoryOptions = useMemo(() => {
    const labels = DDC_CLASSES.map((c) => c.label);
    for (const b of books) {
      if (b.category && !labels.includes(b.category)) labels.push(b.category);
    }
    return labels;
  }, [books]);

  function set(key) {
    return (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  }

  function resetForm() {
    setForm(EMPTY);
    setEditId(null);
  }

  async function handleCoverFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      error("กรุณาเลือกไฟล์ที่เป็นภาพ");
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await resizeCover(file);
      const res = await api("/api/books/cover", { method: "POST", body: { dataUrl } });
      setForm((f) => ({ ...f, coverUrl: res.url }));
      ok("อัปโหลดภาพหน้าปกแล้ว");
    } catch (err) {
      error(err);
    } finally {
      setUploading(false);
    }
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (uploading) return error("รอการอัปโหลดภาพหน้าปกให้เสร็จก่อน");
    setBusy(true);
    const payload = {
      isbn: form.isbn,
      title: form.title,
      author: form.author,
      category: form.category,
      ddc: form.ddc,
      callNumber: form.callNumber,
      coverUrl: form.coverUrl,
      description: form.description,
      shelf: form.shelf,
      totalCopies: Number(form.totalCopies),
    };
    try {
      if (editId) {
        await api(`/api/books/${editId}`, { method: "PUT", body: payload });
        ok(`บันทึกการแก้ไข "${payload.title}" แล้ว`);
      } else {
        await api("/api/books", { method: "POST", body: payload });
        ok(`เพิ่มหนังสือ "${payload.title}" แล้ว`);
      }
      resetForm();
      await load();
    } catch (err) {
      error(err);
    } finally {
      setBusy(false);
    }
  }

  function startEdit(book) {
    setEditId(book.id);
    setForm({
      isbn: book.isbn,
      title: book.title,
      author: book.author,
      category: book.category,
      ddc: book.ddc || "",
      callNumber: book.callNumber || "",
      coverUrl: book.coverUrl || "",
      description: book.description || "",
      shelf: book.shelf,
      totalCopies: book.totalCopies,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function remove(book) {
    if (!confirm(`ลบหนังสือ "${book.title}" ออกจากคลังใช่ไหม? ประวัติการยืมของหนังสือเล่มนี้จะถูกลบด้วย`)) return;
    setBusy(true);
    try {
      await api(`/api/books/${book.id}`, { method: "DELETE" });
      ok(`ลบ "${book.title}" แล้ว`);
      if (editId === book.id) resetForm();
      await load();
    } catch (err) {
      error(err);
    } finally {
      setBusy(false);
    }
  }

  const viewBook = books.find((b) => b.id === viewId) || null;

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>จัดการคลังหนังสือ</h1>
          <p>เพิ่ม แก้ไข ลบหนังสือ พร้อม ISBN หมวดหมู่ระบบดิวอี้ (000–900) เลขเรียกหนังสือ ภาพหน้าปก คำอธิบาย ชั้นวาง และจำนวนเล่ม</p>
        </div>
      </div>

      <div className="card">
        <h2>{editId ? "แก้ไขหนังสือ" : "เพิ่มหนังสือใหม่"}</h2>
        <form onSubmit={onSubmit}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="b-isbn">ISBN (10 หรือ 13 หลัก)</label>
              <input id="b-isbn" className="input" value={form.isbn} onChange={set("isbn")} placeholder="สแกนบาร์โค้ดหรือพิมพ์ ISBN" required />
            </div>
            <div className="field">
              <label htmlFor="b-title">ชื่อหนังสือ</label>
              <input id="b-title" className="input" value={form.title} onChange={set("title")} required />
            </div>
            <div className="field">
              <label htmlFor="b-author">ผู้แต่ง</label>
              <input id="b-author" className="input" value={form.author} onChange={set("author")} />
            </div>
            <div className="field">
              <label htmlFor="b-category">หมวดหมู่หลัก (10 หมวดของดิวอี้)</label>
              <select id="b-category" className="input" value={form.category} onChange={set("category")}>
                <option value="">-- ไม่ระบุหมวดหมู่ --</option>
                {categoryOptions.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="b-ddc">เลขหมู่ (000–999 เติมจุดทศนิยมได้)</label>
              <input id="b-ddc" className="input" value={form.ddc} onChange={set("ddc")} placeholder="เช่น 895.913" />
            </div>
            <div className="field">
              <label htmlFor="b-call-number">เลขเรียกหนังสือ (เลขหมู่ + เลขผู้แต่ง)</label>
              <input id="b-call-number" className="input" value={form.callNumber} onChange={set("callNumber")} placeholder="เช่น 895.913 ค521ส หรือ น ช431ค" />
              <span className="small muted">นวนิยายหรือหนังสืออ้างอิงใช้ตัวย่อได้ เช่น น / อ</span>
            </div>
            <div className="field">
              <label htmlFor="b-shelf">ชั้นวาง</label>
              <input id="b-shelf" className="input" value={form.shelf} onChange={set("shelf")} placeholder="เช่น A1" />
            </div>
            <div className="field">
              <label htmlFor="b-total">จำนวนเล่มทั้งหมด</label>
              <input id="b-total" className="input" type="number" min="1" value={form.totalCopies} onChange={set("totalCopies")} required />
            </div>
            <div className="field cover-field">
              <label htmlFor="b-description">คำอธิบายหนังสือ (แสดงในหน้ารายละเอียด)</label>
              <textarea
                id="b-description"
                className="input"
                rows="4"
                maxLength={3000}
                value={form.description}
                onChange={set("description")}
                placeholder="พิมพ์เรื่องย่อหรือคำอธิบายหนังสือ..."
              />
              <span className="small muted">ไม่เกิน 3,000 ตัวอักษร</span>
            </div>
            <div className="field cover-field">
              <label htmlFor="b-cover">ภาพหน้าปกหนังสือ</label>
              <div className="cover-upload">
                <div className={`cover-preview${form.coverUrl ? "" : " empty"}`}>
                  {form.coverUrl ? <img src={form.coverUrl} alt="ตัวอย่างภาพหน้าปก" /> : <span>ยังไม่มีภาพ</span>}
                </div>
                <div className="cover-controls">
                  <div className="btn-row">
                    <label className="btn btn-secondary btn-sm cover-btn">
                      {uploading ? "กำลังอัปโหลด..." : "เลือกรูปภาพ"}
                      <input id="b-cover" type="file" accept="image/png,image/jpeg,image/webp" onChange={handleCoverFile} disabled={uploading} hidden />
                    </label>
                    {form.coverUrl && !uploading && (
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => setForm((f) => ({ ...f, coverUrl: "" }))}>
                        ลบภาพ
                      </button>
                    )}
                  </div>
                  <input
                    className="input"
                    placeholder="หรือวางลิงก์ภาพ (https://...)"
                    aria-label="ลิงก์ภาพหน้าปก"
                    value={form.coverUrl.startsWith("/uploads/") ? "" : form.coverUrl}
                    onChange={set("coverUrl")}
                  />
                  <span className="small muted">
                    รองรับ JPG, PNG, WebP ระบบย่อขนาดภาพให้อัตโนมัติ
                    {form.coverUrl.startsWith("/uploads/") ? " · ใช้ภาพที่อัปโหลดแล้ว" : ""}
                  </span>
                </div>
              </div>
            </div>
            <div className="field">
              <div className="btn-row">
                <button className="btn" type="submit" disabled={busy || uploading}>
                  {editId ? "บันทึกการแก้ไข" : "เพิ่มหนังสือ"}
                </button>
                {editId && (
                  <button className="btn btn-secondary" type="button" onClick={resetForm}>
                    ยกเลิก
                  </button>
                )}
              </div>
            </div>
          </div>
        </form>
      </div>

      <div className="card">
        <h2>หนังสือในคลัง ({filtered.length})</h2>
        <div className="toolbar">
          <ScannerInput onScan={(code) => setQuery(normalizeIsbn(code))} placeholder="ยิงบาร์โค้ด ISBN เพื่อค้นหาในตาราง" />
          <input
            className="input"
            placeholder="ค้นหาชื่อหนังสือ / ผู้แต่ง / หมวดหมู่ / เลขหมู่ / เลขเรียกหนังสือ / ชั้นวาง / ISBN"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {filtered.length === 0 ? (
          <p className="empty">ไม่พบหนังสือ</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ISBN</th>
                  <th>ภาพ / ชื่อหนังสือ / ผู้แต่ง</th>
                  <th>เลขเรียกหนังสือ</th>
                  <th>หมวดหมู่</th>
                  <th>ชั้นวาง</th>
                  <th className="right">ทั้งหมด</th>
                  <th className="right">คงเหลือ</th>
                  <th className="right">ถูกยืม</th>
                  <th>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((b) => (
                  <tr key={b.id}>
                    <td>{b.isbn}</td>
                    <td>
                      <div className="book-title-cell">
                        <div className="book-thumb">
                          {b.coverUrl ? <img src={b.coverUrl} alt="" loading="lazy" /> : <span aria-hidden="true">📖</span>}
                        </div>
                        <div>
                          {b.title}
                          <div className="small">{b.author || "ไม่ระบุผู้แต่ง"}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      {b.callNumber || "-"}
                      {b.ddc && <div className="small">เลขหมู่ {b.ddc}</div>}
                    </td>
                    <td>{b.category || "-"}</td>
                    <td>{b.shelf || "-"}</td>
                    <td className="right">{b.totalCopies}</td>
                    <td className="right">
                      {b.availableCopies}
                      {b.readyHolds > 0 && <div className="small">จองไว้ {b.readyHolds}</div>}
                    </td>
                    <td className="right">{b.activeLoans}</td>
                    <td>
                      <div className="btn-row">
                        <button className="btn btn-secondary btn-sm" onClick={() => setViewId(b.id)}>ดู</button>
                        <button className="btn btn-secondary btn-sm" onClick={() => startEdit(b)}>แก้ไข</button>
                        <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => remove(b)}>ลบ</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {viewBook && <BookDetailModal book={viewBook} onClose={() => setViewId(null)} />}
      <Toast toast={toast} />
    </div>
  );
}
