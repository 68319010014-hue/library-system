# ระบบยืม-คืนหนังสือห้องสมุด

ระบบห้องสมุดครบวงจร: React (Vite) + Express REST API + PostgreSQL

## สถาปัตยกรรม

- **Frontend**: React + React Router + Vite (`web/`) — หน้าค้นหาหนังสือ โปรไฟล์สมาชิก แดชบอร์ดบรรณารักษ์
- **Backend**: Node.js + Express (`server.js`, `src/`) — REST API, JWT Authentication, แยกสิทธิ์ 3 ระดับ
- **Database**: PostgreSQL 16 (`docker-compose.yml`) — ใช้ Transaction + `SELECT ... FOR UPDATE` ล็อกแถวหนังสือตอนยืม/คืน เพื่อความแม่นยำของสต็อก
- **บาร์โค้ด/QR**: ช่องสแกน ISBN รองรับ USB Barcode Scanner (สแกนแล้วส่ง Enter ทันที) และปุ่มสแกนด้วยกล้องผ่าน `BarcodeDetector` ของเบราว์เซอร์ (ถ้าเบราว์เซอร์รองรับ)

## ฟีเจอร์

| โมดูล | รายละเอียด |
| --- | --- |
| สมาชิกและสิทธิ์ | สมัครสมาชิก, เข้าสู่ระบบด้วย JWT, สิทธิ์ `member` (ผู้ยืม) / `librarian` (บรรณารักษ์) / `admin` (ผู้ดูแลระบบ), ผู้ดูแลระบบระงับ/เปิดใช้งานบัญชีได้ (บัญชีที่ถูกระงับเข้าสู่ระบบไม่ได้ และ token เดิมใช้งานไม่ได้ทันที) และตั้งรหัสผ่านใหม่ให้ผู้ใช้ได้ |
| คลังหนังสือ | เพิ่ม-แก้ไข-ลบ, ISBN (ไม่ซ้ำ), หมวดหมู่หลัก 10 หมวดตามระบบทศนิยมดิวอี้ (000–900), เลขหมู่ (เติมจุดทศนิยมได้), เลขเรียกหนังสือ (เลขหมู่ + เลขผู้แต่ง / ตัวย่อ เช่น น, อ), ชั้นวาง, จำนวนทั้งหมด, จำนวนคงเหลือ, **ภาพหน้าปก** (อัปโหลดรูปหรือใส่ลิงก์), **คำอธิบายหนังสือ** และหน้ารายละเอียดเมื่อกดที่หนังสือ |
| ยืม-คืน | ตัดสต็อกตอนยืม บวกกลับตอนคืน, กำหนดคืน 14 วัน, บันทึกวันที่คืนจริง, ต่ออายุได้ 2 ครั้ง (ไม่เกินกำหนดและไม่มีคิวจองรอ), ยืมได้สูงสุด 5 เล่ม/คน |
| ค่าปรับ | 5 บาท/วัน (คิดตอนคืนเกินกำหนด), ต้องชำระก่อนยืมเล่มใหม่, บรรณารักษ์กดรับชำระได้ |
| แจ้งเตือน | แจ้งเตือนในเว็บเสมอ + อีเมล (SMTP) และ LINE Messaging API (ถ้าตั้งค่า), แจ้งก่อนครบกำหนด 2 วัน, แจ้งหนังสือเกินกำหนดซ้ำอัตโนมัติทุก 3 วัน (พร้อมจำนวนวันเลยกำหนดและค่าประมาณ), แจ้งเมื่อหนังสือที่จองพร้อมรับ, ตัวตรวจทำงานทุก 15 นาที และกดตรวจเองได้ที่แดชบอร์ด |
| จองหนังสือ | จองได้เมื่อไม่มีเล่มว่าง, เข้าคิวตามลำดับ, คืนหนังสือแล้วคิวแรกเป็น "พร้อมรับ" และได้รับแจ้งเตือน, ค้างรับนาน 3 วันจะหมดสิทธิ์และเลื่อนคิวถัดไป |
| รายงาน | รายการค้างส่ง, หนังสือยอดนิยม, ประวัติการยืมรายบุคคล, สต็อกคงเหลือรายชื่อเรื่อง, หนังสือที่ไม่เคยถูกยืม, ค่าปรับรายเดือน, ส่งออก CSV (UTF-8 BOM เปิด Excel ได้) และ PDF (ฝังฟอนต์ไทย) |
| ความปลอดภัย | Security headers (CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy), การจำกัดอัตราการเรียก API และการเข้าสู่ระบบ, ล็อกบัญชีชั่วคราวเมื่อใส่รหัสผ่านผิดหลายครั้ง, นโยบายรหัสผ่าน (อย่างน้อย 8 ตัวอักษร มีตัวอักษรและตัวเลข), ตรวจชนิดและขนาดข้อมูลนำเข้า, ตรวจไฟล์ภาพหน้าปกจาก magic bytes |

## โครงสร้างโปรเจกต์

```text
.
├── server.js              # จุดเริ่มเซิร์ฟเวอร์ Express (เปิดพอร์ตเดียวกับหน้าเว็บ)
├── src/
│   ├── config.js          # อ่านค่าตั้งจาก .env
│   ├── db.js              # pool, transaction, ensureSchema, HttpError
│   ├── schema.sql         # โครงสร้างฐานข้อมูล
│   ├── auth.js            # ตัวช่วย JWT และ middleware ตรวจสิทธิ์
│   ├── security.js        # headers, rate limiter, ล็อกการเข้าสู่ระบบ, ตรวจรหัสผ่าน
│   ├── services.js        # ตรรกะยืม-คืน-จอง-ค่าปรับ-แจ้งเตือน
│   ├── ddc.js             # หมวดหมู่ดิวยี้และเลขเรียกหนังสือ
│   ├── csv.js / pdf.js    # ส่งออกรายงาน
│   ├── notify.js          # ช่องทางแจ้งเตือน (เว็บ/อีเมล/LINE)
│   ├── dates.js
│   └── routes/            # auth, users, books, circulation, fines, reservations, notifications, reports
├── scripts/
│   └── seed.js            # สร้างตาราง + ข้อมูลตัวอย่าง + ปกตัวอย่าง
├── web/                   # หน้าเว็บ React + Vite
│   ├── index.html
│   └── src/               # pages/, components/, api.js, auth.jsx, styles.css
├── uploads/               # ภาพหน้าปกที่อัปโหลด (ไม่เก็บใน git)
├── docker-compose.yml     # PostgreSQL 16
├── .env.example           # ตัวอย่างค่าตั้ง (คัดลอกเป็น .env)
└── .gitignore / .gitattributes / .editorconfig
```

## วิธีติดตั้งและรัน

ต้องมี Node.js 20+ และ Docker

```bash
cp .env.example .env        # แล้วตั้ง JWT_SECRET เป็นข้อความสุ่มยาวอย่างน้อย 32 ตัวอักษร
npm install                 # ติดตั้งไลบรารีฝั่ง API
npm --prefix web install    # ติดตั้งไลบรารีฝั่งหน้าเว็บ
npm run db:up               # เปิด PostgreSQL ที่ 127.0.0.1:5433
npm run seed                # สร้างตาราง + ข้อมูลตัวอย่าง
npm run build               # บิลด์หน้าเว็บลง web/dist
npm start                   # เปิดเว็บที่ http://127.0.0.1:4000
```

สำหรับการพัฒนา (หน้าเว็บจำลองที่ 5173 proxy `/api` ไป 4000):

```bash
npm run dev:api
npm run dev:web
```

## บัญชีทดสอบ

ข้อมูลตัวอย่างจาก `npm run seed` — ใช้สำหรับพัฒนาเท่านั้น ควรเปลี่ยนรหัสผ่านหรือลบก่อนใช้งานจริง

| สิทธิ์ | อีเมล | รหัสผ่าน |
| --- | --- | --- |
| ผู้ดูแลระบบ | admin@library.local | admin1234 |
| บรรณารักษ์ | librarian@library.local | librarian1234 |
| ผู้ยืม | member@library.local | member1234 |
| ผู้ยืม | somchai@library.local | member1234 |

## การตั้งค่า (`.env`)

| ตัวแปร | ค่าเริ่มต้น | ความหมาย |
| --- | --- | --- |
| `DATABASE_URL` | `postgres://library:library@127.0.0.1:5433/library` | ที่อยู่ฐานข้อมูล |
| `API_PORT` | `4000` | พอร์ตเซิร์ฟเวอร์ |
| `JWT_SECRET` | (ต้องตั้ง) | กุญแจเซ็น token |
| `LOAN_DAYS` | `14` | จำนวนวันยืม |
| `MAX_LOANS` | `5` | จำนวนเล่มสูงสุดต่อคน |
| `MAX_RENEWALS` | `2` | จำนวนครั้งที่ต่ออายุได้ |
| `FINE_PER_DAY` | `5` | ค่าปรับต่อวัน (บาท) |
| `DUE_SOON_DAYS` | `2` | แจ้งเตือนล่วงหน้ากี่วัน |
| `OVERDUE_REMIND_DAYS` | `3` | แจ้งเตือนหนังสือเกินกำหนดซ้ำทุกกี่วัน |
| `HOLD_DAYS` | `3` | เก็บหนังสือที่จองไว้ให้กี่วัน |
| `NOTIFY_INTERVAL_MINUTES` | `15` | รอบการทำงานของตัวแจ้งเตือน |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | — | ตั้งค่า SMTP เพื่อส่งอีเมลจริง (ไม่ตั้ง = แจ้งเตือนในเว็บเท่านั้น) |
| `LINE_CHANNEL_ACCESS_TOKEN` | — | Token ของ LINE Official Account (สมาชิกต้องกรอก LINE User ID ในโปรไฟล์) |
| `PDF_FONT_PATH` | — | ฟอนต์ไทยสำหรับ PDF (ถ้าไม่ตั้ง ระบบหา Tahoma ในเครื่องให้อัตโนมัติ) |

ไฟล์ `.env` อยู่ใน `.gitignore` แล้ว จะไม่ถูกส่งขึ้น GitHub ให้ใช้ `.env.example` เป็นตัวอย่าง

## API สรุป

- `POST /api/auth/register`, `POST /api/auth/login`, `GET/PATCH /api/auth/me`
- `GET/POST/PUT/DELETE /api/books`, `POST /api/books/cover` (อัปโหลดภาพหน้าปก) — ค้นหา: `?q=&category=&isbn=&available=1`
- `GET /api/loans/me`, `GET /api/loans?status=&q=` (staff), `POST /api/loans`, `POST /api/loans/:id/return`, `POST /api/loans/:id/renew`
- `GET /api/fines/me`, `GET /api/fines?status=`, `POST /api/fines/:id/pay`
- `POST /api/reservations`, `GET /api/reservations/me`, `GET /api/reservations?status=`, `DELETE /api/reservations/:id`
- `GET /api/notifications/me`, `POST /api/notifications/read-all`, `POST /api/notifications/run`
- `GET /api/reports/summary`, `/overdue`, `/popular`, `/member/:id`, `/stock`, `/never-borrowed`, `/fines-monthly` (ทุกตัวรับ `?format=csv|pdf`), `/members`
- `GET/POST /api/users`, `PATCH /api/users/:id` (admin) — PATCH รับ `role`, `name`, `phone`, `active`
- `POST /api/users/:id/reset-password` (admin) — ตั้งรหัสผ่านใหม่ `{ password }`

## การขึ้น GitHub

1. สร้าง repository ใหม่ (ว่าง) บน GitHub เช่น `library-system`
2. เชื่อม remote แล้ว push:

```bash
git remote add origin https://github.com/<ชื่อผู้ใช้>/library-system.git
git push -u origin main
```

ไฟล์ secrets (`.env`), โฟลเดอร์ `node_modules/`, `web/dist/`, `uploads/` และ `.freebuff/` จะไม่ถูกส่งขึ้นไป
