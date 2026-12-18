CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'librarian', 'admin')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  token_version INTEGER NOT NULL DEFAULT 0,
  phone TEXT,
  line_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email));
-- เติมคอลัมน์สถานะบัญชีให้ฐานข้อมูลเดิมที่สร้างไว้ก่อนหน้า
ALTER TABLE users ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS books (
  id SERIAL PRIMARY KEY,
  isbn TEXT NOT NULL,
  title TEXT NOT NULL,
  author TEXT,
  category TEXT,
  ddc TEXT,
  call_number TEXT,
  cover_url TEXT,
  description TEXT,
  shelf TEXT,
  total_copies INTEGER NOT NULL CHECK (total_copies >= 0),
  available_copies INTEGER NOT NULL CHECK (available_copies >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (available_copies <= total_copies)
);
CREATE UNIQUE INDEX IF NOT EXISTS books_isbn_idx ON books (isbn);
-- เติมคอลัมน์ใหม่ให้ฐานข้อมูลเดิมที่สร้างไว้ก่อนหน้า
ALTER TABLE books ADD COLUMN IF NOT EXISTS ddc TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS call_number TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS cover_url TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS description TEXT;

CREATE TABLE IF NOT EXISTS loans (
  id SERIAL PRIMARY KEY,
  book_id INTEGER NOT NULL REFERENCES books(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  borrowed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_date DATE NOT NULL,
  returned_at TIMESTAMPTZ,
  renew_count INTEGER NOT NULL DEFAULT 0,
  reminded_at TIMESTAMPTZ,
  overdue_reminded_at TIMESTAMPTZ,
  issued_by INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS loans_user_idx ON loans (user_id, returned_at);
CREATE INDEX IF NOT EXISTS loans_book_idx ON loans (book_id, returned_at);
CREATE INDEX IF NOT EXISTS loans_due_idx ON loans (due_date) WHERE returned_at IS NULL;
ALTER TABLE loans ADD COLUMN IF NOT EXISTS overdue_reminded_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS fines (
  id SERIAL PRIMARY KEY,
  loan_id INTEGER NOT NULL UNIQUE REFERENCES loans(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  amount NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
  days_late INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'paid')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ,
  paid_by INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS reservations (
  id SERIAL PRIMARY KEY,
  book_id INTEGER NOT NULL REFERENCES books(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'ready', 'fulfilled', 'cancelled', 'expired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ready_at TIMESTAMPTZ,
  notified_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS reservations_active_uniq
  ON reservations (book_id, user_id) WHERE status IN ('waiting', 'ready');
CREATE INDEX IF NOT EXISTS reservations_queue_idx ON reservations (book_id, status, created_at);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  channels TEXT NOT NULL DEFAULT 'in_app',
  status TEXT NOT NULL DEFAULT 'sent',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, created_at DESC);
