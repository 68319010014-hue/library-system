import { useEffect, useState } from "react";

export function useToast() {
  const [toast, setToast] = useState(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  return {
    toast,
    ok: (text) => setToast({ type: "ok", text }),
    error: (err) => setToast({ type: "error", text: err?.message || String(err) }),
  };
}

export function Toast({ toast }) {
  if (!toast) return null;
  return (
    <div className={`toast ${toast.type}`} role="status">
      <span className="toast-icon" aria-hidden="true">{toast.type === "error" ? "✕" : "✓"}</span>
      <span>{toast.text}</span>
    </div>
  );
}
