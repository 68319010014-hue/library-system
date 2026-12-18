// มาตรการความปลอดภัยพื้นฐาน: security headers, rate limit, ล็อกการลองรหัสผ่าน, นโยบายรหัสผ่าน

export function securityHeaders(req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=(), payment=(), usb=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: https:",
      "connect-src 'self'",
      "media-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  );
  next();
}

// ข้อมูล API ไม่ควรถูกเก็บแคชไว้ในเบราว์เซอร์หรือ proxy
export function apiNoStore(req, res, next) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  next();
}

export function createRateLimiter({ windowMs, max, keyFn, message }) {
  const hits = new Map();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
  }, Math.min(windowMs, 60_000));
  cleanup.unref?.();

  return function rateLimit(req, res, next) {
    const key = keyFn ? keyFn(req) : req.ip || "unknown";
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfter));
      return res.status(429).json({ error: message });
    }
    next();
  };
}

// ล็อกการเดารหัสผ่าน: ผิดติดกัน 5 ครั้งต่อ (IP + อีเมล) ล็อก 15 นาที
const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const loginFailures = new Map();

const loginCleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of loginFailures) {
    if ((entry.lockedUntil && entry.lockedUntil <= now) || (!entry.lockedUntil && now - entry.firstAt > LOGIN_LOCK_MS)) {
      loginFailures.delete(key);
    }
  }
}, 60_000);
loginCleanup.unref?.();

export function loginKey(req, email) {
  return `${req.ip || "unknown"}|${String(email || "").toLowerCase()}`;
}

export function loginLockSeconds(key) {
  const entry = loginFailures.get(key);
  if (!entry?.lockedUntil) return 0;
  const left = entry.lockedUntil - Date.now();
  if (left <= 0) {
    loginFailures.delete(key);
    return 0;
  }
  return Math.ceil(left / 1000);
}

export function recordLoginFailure(key) {
  const now = Date.now();
  let entry = loginFailures.get(key);
  if (!entry || (entry.lockedUntil && entry.lockedUntil <= now) || now - entry.firstAt > LOGIN_LOCK_MS) {
    entry = { count: 0, firstAt: now, lockedUntil: 0 };
  }
  entry.count += 1;
  if (entry.count >= MAX_LOGIN_FAILURES) entry.lockedUntil = now + LOGIN_LOCK_MS;
  loginFailures.set(key, entry);
  return loginLockSeconds(key);
}

export function clearLoginFailures(key) {
  loginFailures.delete(key);
}

export function passwordProblem(password) {
  const p = String(password || "");
  if (p.length < 8) return "รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร";
  if (p.length > 128) return "รหัสผ่านยาวเกิน 128 ตัวอักษร";
  if (!/\p{L}/u.test(p) || !/\d/.test(p)) return "รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข";
  return null;
}
