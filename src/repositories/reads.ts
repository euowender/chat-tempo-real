import type { Db } from "../db";
export class ReadsRepository {
  constructor(private db: Db) {}
  markRead(roomId: number, userId: number, messageId: number): void {
    const current = this.lastRead(roomId, userId);
    const next = Math.max(current, messageId);
    this.db.prepare("INSERT INTO read_receipts (room_id,user_id,last_read_message_id) VALUES (?,?,?) ON CONFLICT(room_id,user_id) DO UPDATE SET last_read_message_id=excluded.last_read_message_id").run(roomId, userId, next);
  }
  lastRead(roomId: number, userId: number): number {
    const row = this.db.prepare("SELECT last_read_message_id FROM read_receipts WHERE room_id=? AND user_id=?").get(roomId, userId) as { last_read_message_id: number } | undefined;
    return row?.last_read_message_id ?? 0;
  }
}
