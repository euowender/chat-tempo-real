import type { Db } from "../db";
export interface MessageRow { id: number; room_id: number; author_id: number; content: string; created_at: string; edited_at: string | null; deleted_at: string | null; }
export interface MessageView { id: number; roomId: number; authorId: number; authorUsername: string; content: string | null; deleted: boolean; edited: boolean; createdAt: string; reactions: { emoji: string; count: number; userIds: number[] }[]; }

export class MessagesRepository {
  constructor(private db: Db) {}
  create(roomId: number, authorId: number, content: string): MessageRow {
    const info = this.db.prepare("INSERT INTO messages (room_id,author_id,content) VALUES (?,?,?)").run(roomId, authorId, content);
    return this.findById(Number(info.lastInsertRowid))!;
  }
  findById(id: number): MessageRow | null {
    return (this.db.prepare("SELECT * FROM messages WHERE id=?").get(id) as MessageRow | undefined) ?? null;
  }
  history(roomId: number, before: number | null, limit: number): MessageRow[] {
    if (before === null) {
      return this.db.prepare("SELECT * FROM messages WHERE room_id=? ORDER BY id DESC LIMIT ?").all(roomId, limit) as MessageRow[];
    }
    return this.db.prepare("SELECT * FROM messages WHERE room_id=? AND id < ? ORDER BY id DESC LIMIT ?").all(roomId, before, limit) as MessageRow[];
  }
  edit(id: number, content: string): MessageRow {
    this.db.prepare("UPDATE messages SET content=?, edited_at=datetime('now') WHERE id=?").run(content, id);
    return this.findById(id)!;
  }
  softDelete(id: number): MessageRow {
    this.db.prepare("UPDATE messages SET deleted_at=datetime('now') WHERE id=?").run(id);
    return this.findById(id)!;
  }
  countAll(): number { return (this.db.prepare("SELECT COUNT(*) AS c FROM messages").get() as { c: number }).c; }
  countUnread(roomId: number, userId: number, lastRead: number): number {
    return (this.db.prepare("SELECT COUNT(*) AS c FROM messages WHERE room_id=? AND id > ? AND author_id != ? AND deleted_at IS NULL").get(roomId, lastRead, userId) as { c: number }).c;
  }
  toView(row: MessageRow, username: string, reactions: { emoji: string; count: number; userIds: number[] }[]): MessageView {
    const deleted = row.deleted_at !== null;
    return {
      id: row.id, roomId: row.room_id, authorId: row.author_id, authorUsername: username,
      content: deleted ? null : row.content, deleted, edited: row.edited_at !== null,
      createdAt: row.created_at, reactions,
    };
  }
}
