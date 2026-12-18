import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "./auth.jsx";
import { ROLE_LABEL } from "./labels.js";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import Catalog from "./pages/Catalog.jsx";
import Profile from "./pages/Profile.jsx";
import StaffDashboard from "./pages/StaffDashboard.jsx";
import StaffCatalog from "./pages/StaffCatalog.jsx";
import StaffCirculation from "./pages/StaffCirculation.jsx";
import StaffUsers from "./pages/StaffUsers.jsx";

function isStaff(user) {
  return user && (user.role === "librarian" || user.role === "admin");
}

function Shell({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const staff = isStaff(user);

  return (
    <>
      <header className="topbar">
        <NavLink to={staff ? "/staff" : "/"} className="brand">
          <span className="brand-mark" aria-hidden="true">📚</span>
          <span>ระบบห้องสมุด</span>
        </NavLink>
        <nav className="nav">
          <NavLink to="/" end>ค้นหาหนังสือ</NavLink>
          {staff && <NavLink to="/staff" end>แดชบอร์ด</NavLink>}
          {staff && <NavLink to="/staff/catalog">จัดการคลังหนังสือ</NavLink>}
          {staff && <NavLink to="/staff/circulation">งานยืม-คืน</NavLink>}
          {user?.role === "admin" && <NavLink to="/staff/users">จัดการผู้ใช้</NavLink>}
          <NavLink to="/profile">โปรไฟล์ของฉัน</NavLink>
        </nav>
        <div className="userbox">
          <span className="avatar" aria-hidden="true">{user?.name?.trim().charAt(0) || "ผ"}</span>
          <div className="who">
            {user?.name}
            <small>{ROLE_LABEL[user?.role] || user?.role}</small>
          </div>
          <button
            className="btn-link"
            onClick={() => {
              logout();
              navigate("/login");
            }}
          >
            ออกจากระบบ
          </button>
        </div>
      </header>
      <main className="container">{children}</main>
    </>
  );
}

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="page-loading">กำลังโหลด...</div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Shell>{children}</Shell>;
}

function RequireStaff({ children, adminOnly = false }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="page-loading">กำลังโหลด...</div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!isStaff(user)) return <Navigate to="/" replace />;
  if (adminOnly && user.role !== "admin") return <Navigate to="/staff" replace />;
  return <Shell>{children}</Shell>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/" element={<RequireAuth><Catalog /></RequireAuth>} />
      <Route path="/profile" element={<RequireAuth><Profile /></RequireAuth>} />
      <Route path="/staff" element={<RequireStaff><StaffDashboard /></RequireStaff>} />
      <Route path="/staff/catalog" element={<RequireStaff><StaffCatalog /></RequireStaff>} />
      <Route path="/staff/circulation" element={<RequireStaff><StaffCirculation /></RequireStaff>} />
      <Route path="/staff/users" element={<RequireStaff adminOnly><StaffUsers /></RequireStaff>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
