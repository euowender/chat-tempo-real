import type { Db } from "../db";
export interface RoomRow { id: number; name: string; description: string; is_private: number; owner_id: number; created_at: string; }
export class RoomsRepository {
  constructor(private db: Db) {}
  create(name: string, description: string, isPrivate: boolean, ownerId: number): RoomRow {
    const info = this.db.prepare("INSERT INTO rooms (name,description,is_private,owner_id) VALUES (?,?,?,?)").run(name, description, isPrivate ? 1 : 0, ownerId);
    const room = this.findById(Number(info.lastInsertRowid))!;
    this.addMember(room.id, ownerId);
    return room;
  }
  findById(id: number): RoomRow | null {
    return (this.db.prepare("SELECT * FROM rooms WHERE id=?").get(id) as RoomRow | undefined) ?? null;
  }
  listVisible(userId: number): RoomRow[] {
    return this.db.prepare(`
      SELECT DISTINCT r.* FROM rooms r
      LEFT JOIN room_members m ON m.room_id=r.id AND m.user_id=?
      WHERE r.is_private=0 OR m.user_id IS NOT NULL
      ORDER BY r.id ASC`).all(userId) as RoomRow[];
  }
  delete(id: number): void { this.db.prepare("DELETE FROM rooms WHERE id=?").run(id); }
  isMember(roomId: number, userId: number): boolean {
    return !!this.db.prepare("SELECT 1 FROM room_members WHERE room_id=? AND user_id=?").get(roomId, userId);
  }
  addMember(roomId: number, userId: number): void {
    this.db.prepare("INSERT OR IGNORE INTO room_members (room_id,user_id) VALUES (?,?)").run(roomId, userId);
  }
  removeMember(roomId: number, userId: number): void {
    this.db.prepare("DELETE FROM room_members WHERE room_id=? AND user_id=?").run(roomId, userId);
  }
  members(roomId: number): { id: number; username: string }[] {
    return this.db.prepare("SELECT u.id, u.username FROM room_members m JOIN users u ON u.id=m.user_id WHERE m.room_id=? ORDER BY u.username").all(roomId) as { id: number; username: string }[];
  }
  count(): number {
    return (this.db.prepare("SELECT COUNT(*) AS c FROM rooms").get() as { c: number }).c;
  }
}
