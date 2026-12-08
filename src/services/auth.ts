import { UsersRepository } from "../repositories/users";
import { hashPassword, verifyPassword } from "../domain/password";
import { signToken } from "../domain/jwt";
import { conflict, unauthorized } from "../domain/errors";
import type { Config } from "../config";

export class AuthService {
  constructor(private users: UsersRepository, private config: Config) {}
  async register(username: string, email: string, password: string) {
    if (this.users.findByUsername(username)) throw conflict("username_taken", "Username já em uso");
    if (this.users.findByEmail(email)) throw conflict("email_taken", "E-mail já em uso");
    const user = this.users.create(username, email, hashPassword(password));
    const token = await signToken({ sub: String(user.id), username: user.username }, this.config.jwtSecret, this.config.jwtExpiresIn);
    return { token, user: { id: user.id, username: user.username, email: user.email } };
  }
  async login(identifier: string, password: string) {
    const user = this.users.findByIdentifier(identifier);
    if (!user || !verifyPassword(password, user.password_hash)) throw unauthorized("Credenciais inválidas");
    const token = await signToken({ sub: String(user.id), username: user.username }, this.config.jwtSecret, this.config.jwtExpiresIn);
    return { token, user: { id: user.id, username: user.username, email: user.email } };
  }
}
