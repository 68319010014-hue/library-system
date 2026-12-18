import { Router } from "express";
import { query, HttpError } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
import { runNotificationWorker } from "../services.js";

const router = Router();
router.use(requireAuth);

function notificationView(n) {
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    channels: String(n.channels || "").split("+").filter(Boolean),
    status: n.status,
    createdAt: n.created_at,
    readAt: n.read_at,
  };
}

router.get("/me", async (req, res) => {
  const { rows } = await query(
    "SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50",
    [req.user.id],
  );
  res.json(rows.map(notificationView));
});

router.post("/read-all", async (req, res) => {
  await query("UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL", [req.user.id]);
  res.json({ ok: true });
});

// Staff can run the reminder/expiry check immediately.
router.post("/run", requireRole("librarian", "admin"), async (req, res) => {
  res.json(await runNotificationWorker());
});

export default router;
