-- Notifications are user-owned records. Keep the association intact instead
-- of silently deleting notification history when a User is removed.
ALTER TABLE "Notification" DROP CONSTRAINT IF EXISTS "Notification_recipientId_fkey";
ALTER TABLE "Notification"
  ADD CONSTRAINT "Notification_recipientId_fkey"
  FOREIGN KEY ("recipientId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Supports the existing unread-count query efficiently.
CREATE INDEX IF NOT EXISTS "Notification_recipientId_readAt_idx"
  ON "Notification"("recipientId", "readAt");
