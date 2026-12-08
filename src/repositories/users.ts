import type { Db } from "../db";
export interface UserRow { id: number; username: string; email: string; password_hash: string; created_at: string; }
export class UsersRepository {
  constructor(private db: Db) {}
  create(username: string, email: string, passwordHash: string): UserRow {
    const info = this.db.prepare("INSERT INTO users (username,email,password_hash) VALUES (?,?,?)").run(username, email, passwordHash);
    return this.findById(Number(info.lastInsertRowid))!;
  }
  findById(id: number): UserRow | null {
    return (this.db.prepare("SELECT * FROM users WHERE id=?").get(id) as UserRow | undefined) ?? null;
  }
  findByUsername(username: string): UserRow | null {
    return (this.db.prepare("SELECT * FROM users WHERE username=?").get(username) as UserRow | undefined) ?? null;
  }
  findByEmail(email: string): UserRow | null {
    return (this.db.prepare("SELECT * FROM users WHERE email=?").get(email) as UserRow | undefined) ?? null;
  }
  findByIdentifier(identifier: string): UserRow | null {
    return this.findByUsername(identifier) ?? this.findByEmail(identifier);
  }
}
