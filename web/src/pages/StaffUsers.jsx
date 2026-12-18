import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { Toast, useToast } from "../components/Toast.jsx";
import { ROLE_LABEL, formatDateTime } from "../labels.js";

const EMPTY = { name: "", email: "", password: "", role: "librarian" };

export default function StaffUsers() {
  const { user: me } = useAuth();
  const { toast, ok, error } = useToast();
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);

  async function load(q = query) {
    try {
      const params = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
      setUsers(await api(`/api/users${params}`));
    } catch (err) {
      error(err);
    }
  }

  useEffect(() => {
    load("");
  }, []);

  function set(key) {
    return (e) => setForm({ ...form, [key]: e.target.value });
  }

  async function changeRole(target, role) {
    setBusy(true);
    try {
      await api(`/api/users/${target.id}`, { method: "PATCH", body: { role } });
      ok(`เปลี่ยนสิทธิ์ของ ${target.name} เป็น ${ROLE_LABEL[role]} แล้ว`);
      await load();
    } catch (err) {
      error(err);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(target) {
    const next = !target.active;
    if (!confirm(`${next ? "เปิดใช้งาน" : "ระงับ"}บัญชี ${target.name} (${target.email}) ใช่ไหม?${next ? "" : "\nผู้ใช้จะเข้าสู่ระบบไม่ได้จนกว่าจะเปิดใช้งานอีกครั้ง"}`)) return;
    setBusy(true);
    try {
      await api(`/api/users/${target.id}`, { method: "PATCH", body: { active: next } });
      ok(`${next ? "เปิดใช้งาน" : "ระงับ"}บัญชี ${target.email} แล้ว`);
      await load();
    } catch (err) {
      error(err);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(target) {
    const password = window.prompt(`ตั้งรหัสผ่านใหม่ให้ ${target.name} (${target.email})\nอย่างน้อย 8 ตัวอักษร มีตัวอักษรและตัวเลข`);
    if (password === null) return;
    if (password.length < 8) {
      error("รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร");
      return;
    }
    if (!/\p{L}/u.test(password) || !/\d/.test(password)) {
      error("รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข");
      return;
    }
    setBusy(true);
    try {
      await api(`/api/users/${target.id}/reset-password`, { method: "POST", body: { password } });
      ok(`รีเซ็ตรหัสผ่านของ ${target.email} แล้ว`);
    } catch (err) {
      error(err);
    } finally {
      setBusy(false);
    }
  }

  async function createUser(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await api("/api/users", { method: "POST", body: form });
      ok(`สร้างบัญชี ${created.email} (${ROLE_LABEL[created.role]}) แล้ว`);
      setForm(EMPTY);
      await load();
    } catch (err) {
      error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>จัดการผู้ใช้และสิทธิ์</h1>
          <p>เฉพาะผู้ดูแลระบบ: สร้างบัญชี กำหนดสิทธิ์ ระงับ/เปิดใช้งานบัญชี และรีเซ็ตรหัสผ่าน</p>
        </div>
      </div>

      <div className="card">
        <h2>สร้างบัญชีใหม่</h2>
        <form onSubmit={createUser}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="u-name">ชื่อ-นามสกุล</label>
              <input id="u-name" className="input" value={form.name} onChange={set("name")} required />
            </div>
            <div className="field">
              <label htmlFor="u-email">อีเมล</label>
              <input id="u-email" className="input" type="email" value={form.email} onChange={set("email")} required />
            </div>
            <div className="field">
              <label htmlFor="u-password">รหัสผ่าน (อย่างน้อย 8 ตัวอักษร มีตัวอักษรและตัวเลข)</label>
              <input id="u-password" className="input" type="password" value={form.password} onChange={set("password")} required minLength={8} />
            </div>
            <div className="field">
              <label htmlFor="u-role">สิทธิ์</label>
              <select id="u-role" className="input" value={form.role} onChange={set("role")}>
                <option value="member">ผู้ยืม</option>
                <option value="librarian">บรรณารักษ์</option>
                <option value="admin">ผู้ดูแลระบบ</option>
              </select>
            </div>
            <div className="field">
              <button className="btn" type="submit" disabled={busy}>สร้างบัญชี</button>
            </div>
          </div>
        </form>
      </div>

      <div className="card">
        <h2>ผู้ใช้ทั้งหมด ({users.length})</h2>
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            load();
          }}
        >
          <input
            className="input"
            placeholder="ค้นหาชื่อหรืออีเมล"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="btn btn-secondary" type="submit">ค้นหา</button>
        </form>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ชื่อ</th>
                <th>อีเมล</th>
                <th>กำลังยืม</th>
                <th>ค่าปรับค้าง</th>
                <th>สมัครเมื่อ</th>
                <th>สิทธิ์</th>
                <th>สถานะ</th>
                <th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    {u.name}
                    {u.id === me.id && <span className="badge blue" style={{ marginLeft: 6 }}>คุณ</span>}
                    {u.phone && <div className="small">{u.phone}</div>}
                  </td>
                  <td>{u.email}</td>
                  <td>{u.activeLoans}</td>
                  <td>{u.unpaidFines > 0 ? <span className="badge red">{u.unpaidFines}</span> : "0"}</td>
                  <td>{formatDateTime(u.createdAt)}</td>
                  <td>
                    <select
                      className="input"
                      style={{ width: "auto", padding: "5px 8px" }}
                      value={u.role}
                      disabled={busy || u.id === me.id}
                      onChange={(e) => changeRole(u, e.target.value)}
                      aria-label={`สิทธิ์ของ ${u.name}`}
                    >
                      <option value="member">ผู้ยืม</option>
                      <option value="librarian">บรรณารักษ์</option>
                      <option value="admin">ผู้ดูแลระบบ</option>
                    </select>
                  </td>
                  <td>
                    {u.active ? <span className="badge">ใช้งาน</span> : <span className="badge red">ถูกระงับ</span>}
                  </td>
                  <td>
                    <div className="btn-row">
                      <button
                        className="btn btn-secondary btn-sm"
                        disabled={busy || u.id === me.id}
                        title={u.id === me.id ? "ระงับบัญชีของตัวเองไม่ได้" : undefined}
                        onClick={() => toggleActive(u)}
                      >
                        {u.active ? "ระงับบัญชี" : "เปิดใช้งาน"}
                      </button>
                      <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => resetPassword(u)}>
                        รีเซ็ตรหัสผ่าน
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Toast toast={toast} />
    </div>
  );
}
