import type { Db } from "../db";
export class ReactionsRepository {
  constructor(private db: Db) {}
  toggle(messageId: number, userId: number, emoji: string): { added: boolean } {
    const existing = this.db.prepare("SELECT 1 FROM reactions WHERE message_id=? AND user_id=? AND emoji=?").get(messageId, userId, emoji);
    if (existing) {
      this.db.prepare("DELETE FROM reactions WHERE message_id=? AND user_id=? AND emoji=?").run(messageId, userId, emoji);
      return { added: false };
    }
    this.db.prepare("INSERT INTO reactions (message_id,user_id,emoji) VALUES (?,?,?)").run(messageId, userId, emoji);
    return { added: true };
  }
  aggregate(messageId: number): { emoji: string; count: number; userIds: number[] }[] {
    const rows = this.db.prepare("SELECT emoji, user_id FROM reactions WHERE message_id=? ORDER BY emoji, user_id").all(messageId) as { emoji: string; user_id: number }[];
    const map = new Map<string, number[]>();
    for (const r of rows) { const a = map.get(r.emoji) ?? []; a.push(r.user_id); map.set(r.emoji, a); }
    return [...map.entries()].map(([emoji, userIds]) => ({ emoji, count: userIds.length, userIds }));
  }
}
