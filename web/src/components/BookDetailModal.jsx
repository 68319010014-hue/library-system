import { useEffect } from "react";

export default function BookDetailModal({ book, onClose, children }) {
  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!book) return null;

  const free = book.freeToBorrow;
  const badge = free > 0
    ? <span className="badge">ว่าง {free}/{book.totalCopies} เล่ม</span>
    : book.readyHolds > 0 && book.availableCopies > 0
      ? <span className="badge amber">รอผู้จองมารับ</span>
      : <span className="badge red">ไม่มีเล่มว่าง</span>;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal detail-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`รายละเอียด ${book.title}`}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="modal-close" onClick={onClose} aria-label="ปิดหน้าต่างรายละเอียด">✕</button>
        <div className="detail-top">
          <div className="detail-cover">
            {book.coverUrl ? (
              <img src={book.coverUrl} alt={`ภาพหน้าปก ${book.title}`} />
            ) : (
              <div className="book-cover-fallback" aria-hidden="true">📖</div>
            )}
          </div>
          <div className="detail-head">
            <div className="detail-title-row">
              <h2>{book.title}</h2>
              {badge}
            </div>
            <p className="muted">ผู้แต่ง: {book.author || "ไม่ระบุผู้แต่ง"}</p>
            <dl className="detail-meta">
              <div><dt>ISBN</dt><dd>{book.isbn}</dd></div>
              {book.callNumber && <div><dt>เลขเรียกหนังสือ</dt><dd>{book.callNumber}</dd></div>}
              {book.category && <div><dt>หมวดหมู่</dt><dd>{book.category}</dd></div>}
              {book.ddc && <div><dt>เลขหมู่ (ดิวอี้)</dt><dd>{book.ddc}</dd></div>}
              {book.shelf && <div><dt>ชั้นวาง</dt><dd>{book.shelf}</dd></div>}
              <div>
                <dt>คงเหลือ</dt>
                <dd>
                  {book.availableCopies}/{book.totalCopies} เล่ม
                  {book.readyHolds > 0 ? ` · ถูกจองไว้ ${book.readyHolds} เล่ม` : ""}
                  {book.waitingCount > 0 ? ` · รอคิว ${book.waitingCount} คน` : ""}
                </dd>
              </div>
            </dl>
          </div>
        </div>
        <div className="detail-desc">
          <h3>คำอธิบาย</h3>
          {book.description
            ? <p>{book.description}</p>
            : <p className="muted">ยังไม่มีคำอธิบายสำหรับหนังสือเล่มนี้</p>}
        </div>
        {children && <div className="detail-actions">{children}</div>}
      </div>
    </div>
  );
}
