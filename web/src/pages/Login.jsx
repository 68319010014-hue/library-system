import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth.jsx";

export default function Login() {
  const { user, login, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const roleOf = (u) => (u.role === "librarian" || u.role === "admin" ? "/staff" : "/");
  const target = location.state?.from || (user ? roleOf(user) : "/");

  if (!loading && user) return <Navigate to={target} replace />;

  async function onSubmit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const logged = await login(email, password);
      const from = location.state?.from;
      navigate(from || roleOf(logged), { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-mark" aria-hidden="true">📚</div>
        <h1>ระบบยืม-คืนหนังสือห้องสมุด</h1>
        <p className="sub">เข้าสู่ระบบเพื่อยืม จอง และจัดการหนังสือ</p>
        <form onSubmit={onSubmit}>
          <div className="field">
            <label htmlFor="email">อีเมล</label>
            <input id="email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          </div>
          <div className="field">
            <label htmlFor="password">รหัสผ่าน</label>
            <input id="password" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          {error && <p className="field-error">{error}</p>}
          <button className="btn" type="submit" disabled={busy}>{busy ? "กำลังเข้าสู่ระบบ..." : "เข้าสู่ระบบ"}</button>
        </form>
        <p className="auth-switch">
          ยังไม่มีบัญชี? <Link to="/register">สมัครสมาชิก</Link>
        </p>
      </div>
    </div>
  );
}
