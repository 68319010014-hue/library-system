import bcrypt from "bcryptjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureSchema, query, pool } from "../src/db.js";

await ensureSchema();

const COVERS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "uploads", "covers");
fs.mkdirSync(COVERS_DIR, { recursive: true });
const COVER_PALETTES = [
  ["#1d4e89", "#2f6fb0"],
  ["#7a2e2e", "#b5483c"],
  ["#1f5f4a", "#2f8a6a"],
  ["#4a2c7a", "#7a52b8"],
  ["#8a5a12", "#c98a1f"],
  ["#14505c", "#1f7f8f"],
  ["#243447", "#3e5a78"],
  ["#5c2c55", "#96427f"],
];

function escapeXml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapText(value, maxChars, maxLines) {
  const words = String(value || "").trim().split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    if (!line) line = word;
    else if (line.length + word.length + 1 <= maxChars) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  // ถ้าคำเดียวยาวเกิน ให้ตัดตามจำนวนตัวอักษร
  const out = [];
  for (const item of lines) {
    if (item.length <= maxChars) out.push(item);
    else {
      for (let i = 0; i < item.length && out.length < maxLines; i += maxChars) out.push(item.slice(i, i + maxChars));
    }
  }
  if (out.length > maxLines) {
    const trimmed = out.slice(0, maxLines);
    trimmed[maxLines - 1] = `${trimmed[maxLines - 1].slice(0, maxChars - 1)}…`;
    return trimmed;
  }
  return out;
}

function buildCoverSvg(book, index) {
  const [c1, c2] = COVER_PALETTES[index % COVER_PALETTES.length];
  const titleLines = wrapText(book.title, 12, 4);
  const authorLines = wrapText(book.author, 24, 2);
  const titleY = titleLines.length >= 4 ? 150 : titleLines.length === 3 ? 178 : 230;
  const titleSvg = titleLines
    .map((line, i) => `<text x="46" y="${titleY + i * 46}" font-size="33" font-weight="700" fill="#ffffff">${escapeXml(line)}</text>`)
    .join("\n  ");
  const authorSvg = authorLines
    .map((line, i) => `<text x="46" y="${492 + i * 26}" font-size="19" fill="rgba(255,255,255,0.9)">${escapeXml(line)}</text>`)
    .join("\n  ");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600" role="img" aria-label="${escapeXml(book.title)}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${c1}"/>
      <stop offset="1" stop-color="${c2}"/>
    </linearGradient>
  </defs>
  <rect width="400" height="600" fill="url(#g)"/>
  <circle cx="340" cy="70" r="110" fill="rgba(255,255,255,0.08)"/>
  <circle cx="60" cy="540" r="90" fill="rgba(0,0,0,0.12)"/>
  <rect x="0" y="0" width="18" height="600" fill="rgba(0,0,0,0.2)"/>
  <text x="46" y="66" font-size="19" font-weight="600" letter-spacing="2" fill="rgba(255,255,255,0.85)">ห้องสมุด</text>
  <rect x="46" y="82" width="54" height="4" rx="2" fill="#f2c65a"/>
  ${titleSvg}
  ${authorSvg}
  <rect x="46" y="548" width="${Math.max(120, (book.callNumber || "").length * 11 + 34)}" height="34" rx="17" fill="rgba(0,0,0,0.28)"/>
  <text x="63" y="571" font-size="17" font-weight="600" fill="#f6d27a">${escapeXml(book.callNumber || book.isbn)}</text>
</svg>
`;
}

function ensureSeedCover(book, index) {
  const filename = `seed-${book.isbn}.svg`;
  const filePath = path.join(COVERS_DIR, filename);
  if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, buildCoverSvg(book, index), "utf8");
  return `/uploads/covers/${filename}`;
}

const USERS = [
  { name: "ผู้ดูแลระบบ", email: "admin@library.local", password: "admin1234", role: "admin" },
  { name: "บรรณารักษ์ ใจดี", email: "librarian@library.local", password: "librarian1234", role: "librarian" },
  { name: "สมาชิก ทดสอบ", email: "member@library.local", password: "member1234", role: "member" },
  { name: "สมชาย มีสุข", email: "somchai@library.local", password: "member1234", role: "member" },
];

const LIT = "800 – วรรณกรรม";
const BOOKS = [
  { isbn: "9789749351556", title: "สี่แผ่นดิน", author: "ม.ร.ว. คึกฤทธิ์ ปราโมช", category: LIT, ddc: "895.913", callNumber: "895.913 ค521ส", shelf: "A1", total: 2, description: "นวนิยายอิงประวัติศาสตร์ไทยร่วมสมัย สะท้อนวิถีชีวิตและสังคมไทยผ่านชีวิตของแม่พลอย ตั้งแต่สมัยรัชกาลที่ 5 จนถึงหลังการเปลี่ยนแปลงการปกครอง พ.ศ. 2475" },
  { isbn: "9789749901010", title: "ขุนช้างขุนแผน", author: "กวีชาวบ้าน", category: LIT, ddc: "895.911", callNumber: "895.911 ก283ข", shelf: "A2", total: 2, description: "วรรณคดีไทยสมัยกรุงศรีอยุธยา เรื่องราวความรักของขุนแผนกับนางพิมพ์ การรบ และการใช้เวทมนตร์คาถา ถ่ายทอดวัฒนธรรมและคติความเชื่อของคนไทย" },
  { isbn: "9789748580077", title: "คำพิพากษา", author: "ชาติ กอบจิตติ", category: LIT, ddc: "895.913", callNumber: "น ช431ค", shelf: "A3", total: 1, description: "นวนิยายแนวเหมือนจริง เล่าชีวิตของไพร่หนุ่มชื่อฟักที่ถูกสังคมกดขี่และตัดสินอย่างไม่เป็นธรรม สะท้อนปัญหาความเหลื่อมล้ำในสังคมไทย" },
  { isbn: "9789746000120", title: "แฮร์รี่ พอตเตอร์กับศิลาอาถรรพ์", author: "J.K. Rowling", category: LIT, ddc: "823.914", callNumber: "823.914 ร957ฮ", shelf: "B1", total: 3, description: "แฮร์รี่ พอตเตอร์ เด็กกำพร้าพบว่าเขาเป็นพ่อมด และได้เข้าเรียนที่โรงเรียนฮอกวอตส์ พร้อมผจญภัยเพื่อปกป้องศิลาอาถรรพ์" },
  { isbn: "9786160400001", title: "เจ้าชายน้อย", author: "อองตวน เดอ แซงเตกซูเปรี", category: LIT, ddc: "843.912", callNumber: "843.912 ซ898จ", shelf: "B2", total: 2, description: "เรื่องสั้นคลาสสิกของฝรั่งเศส เล่าถึงเด็กชายจากดาวดวงเล็กที่เดินทางมายังโลก ผ่านคำถามเรียบง่ายเกี่ยวกับมิตรภาพ ความรัก และสิ่งที่สำคัญที่สุดในชีวิต" },
  { isbn: "9786160000001", title: "ประวัติศาสตร์ไทยสมัยใหม่", author: "ชาญวิทย์ เกษตรศิริ", category: "900 – ประวัติศาสตร์และภูมิศาสตร์", ddc: "959.3", callNumber: "959.3 ช442ป", shelf: "C1", total: 1, description: "หนังสือประวัติศาสตร์ไทยตั้งแต่การปฏิรูปประเทศในสมัยรัชกาลที่ 5 การเปลี่ยนแปลงการปกครอง พ.ศ. 2475 จนถึงพัฒนาการทางการเมืองและเศรษฐกิจในยุคปัจจุบัน" },
  { isbn: "9786160000002", title: "คู่มือเขียนโปรแกรมด้วย Node.js", author: "ทีมผู้เขียน", category: "000 – วิทยาการคอมพิวเตอร์ สารสนเทศ และงานทั่วไป", ddc: "005.133", callNumber: "005.133 ท531ค", shelf: "C2", total: 2, description: "คู่มือเรียนรู้การเขียนโปรแกรมฝั่งเซิร์ฟเวอร์ด้วย Node.js ตั้งแต่พื้นฐาน JavaScript การสร้าง REST API การจัดการฐานข้อมูล ไปจนถึงการนำระบบขึ้นใช้งานจริง" },
  { isbn: "9786160000003", title: "วิทยาศาสตร์รอบตัว", author: "ทีมผู้เขียน", category: "500 – วิทยาศาสตร์ (และคณิตศาสตร์)", ddc: "500", callNumber: "500 ท531ว", shelf: "C3", total: 1, description: "หนังสือวิทยาศาสตร์สำหรับผู้อ่านทั่วไป อธิบายปรากฏการณ์ในชีวิตประจำวันด้วยภาษาที่เข้าใจง่าย ครอบคลุมฟิสิกส์ เคมี ชีววิทยา และดาราศาสตร์เบื้องต้น" },
];

console.log("--- ผู้ใช้ตัวอย่าง");
for (const u of USERS) {
  const exists = await query("SELECT 1 FROM users WHERE lower(email) = $1", [u.email]);
  if (exists.rowCount) {
    console.log(`มีอยู่แล้ว: ${u.email}`);
    continue;
  }
  const hash = await bcrypt.hash(u.password, 10);
  await query(
    "INSERT INTO users (name, email, password_hash, role, phone) VALUES ($1, $2, $3, $4, $5)",
    [u.name, u.email, hash, u.role, "0800000000"],
  );
  console.log(`สร้างแล้ว: ${u.email} / ${u.password} (${u.role})`);
}

console.log("--- หนังสือตัวอย่าง");
for (const [i, b] of BOOKS.entries()) {
  const coverUrl = ensureSeedCover(b, i);
  const exists = await query("SELECT 1 FROM books WHERE isbn = $1", [b.isbn]);
  if (exists.rowCount) {
    await query(
      `UPDATE books SET cover_url = COALESCE(NULLIF(cover_url, ''), $1), description = COALESCE(NULLIF(description, ''), $2)
        WHERE isbn = $3`,
      [coverUrl, b.description, b.isbn],
    );
    console.log(`มีอยู่แล้ว: ${b.title}`);
    continue;
  }
  await query(
    `INSERT INTO books (isbn, title, author, category, ddc, call_number, cover_url, description, shelf, total_copies, available_copies)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)`,
    [b.isbn, b.title, b.author, b.category, b.ddc, b.callNumber, coverUrl, b.description, b.shelf, b.total],
  );
  console.log(`สร้างแล้ว: ${b.title} (${b.total} เล่ม)`);
}

await pool.end();
console.log("seed เสร็จสิ้น");
