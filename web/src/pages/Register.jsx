import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../auth.jsx";

export default function Register() {
  const { user, register, loading } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: "", email: "", phone: "", password: "", confirm: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!loading && user) return <Navigate to="/" replace />;

  function set(key) {
    return (e) => setForm({ ...form, [key]: e.target.value });
  }

  async function onSubmit(e) {
    e.preventDefault();
    setError("");
    if (form.password.length < 8) {
      setError("รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร");
      return;
    }
    if (!/\p{L}/u.test(form.password) || !/\d/.test(form.password)) {
      setError("รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข");
      return;
    }
    if (form.password !== form.confirm) {
      setError("รหัสผ่านยืนยันไม่ตรงกัน");
      return;
    }
    setBusy(true);
    try {
      await register({ name: form.name, email: form.email, phone: form.phone, password: form.password });
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-mark" aria-hidden="true">📝</div>
        <h1>สมัครสมาชิก</h1>
        <p className="sub">สมัครฟรี เข้าสู่ระบบได้ทันทีหลังสมัคร</p>
        <form onSubmit={onSubmit}>
          <div className="field">
            <label htmlFor="name">ชื่อ-นามสกุล</label>
            <input id="name" className="input" value={form.name} onChange={set("name")} required autoFocus />
          </div>
          <div className="field">
            <label htmlFor="email">อีเมล</label>
            <input id="email" className="input" type="email" value={form.email} onChange={set("email")} required />
          </div>
          <div className="field">
            <label htmlFor="phone">เบอร์โทรศัพท์ (ไม่บังคับ)</label>
            <input id="phone" className="input" value={form.phone} onChange={set("phone")} />
          </div>
          <div className="field">
            <label htmlFor="password">รหัสผ่าน (อย่างน้อย 8 ตัวอักษร มีตัวอักษรและตัวเลข)</label>
            <input id="password" className="input" type="password" value={form.password} onChange={set("password")} required minLength={8} />
          </div>
          <div className="field">
            <label htmlFor="confirm">ยืนยันรหัสผ่าน</label>
            <input id="confirm" className="input" type="password" value={form.confirm} onChange={set("confirm")} required minLength={8} />
          </div>
          {error && <p className="field-error">{error}</p>}
          <button className="btn" type="submit" disabled={busy}>{busy ? "กำลังสมัคร..." : "สมัครสมาชิก"}</button>
        </form>
        <p className="auth-switch">
          มีบัญชีแล้ว? <Link to="/login">เข้าสู่ระบบ</Link>
        </p>
      </div>
    </div>
  );
}
