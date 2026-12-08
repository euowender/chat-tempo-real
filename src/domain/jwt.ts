import { SignJWT, jwtVerify } from "jose";
import { parseExpiresIn } from "../config";

export interface TokenPayload { sub: string; username: string; }

export async function signToken(payload: TokenPayload, secret: string, expiresIn: string): Promise<string> {
  const key = new TextEncoder().encode(secret);
  const seconds = parseExpiresIn(expiresIn);
  return new SignJWT({ username: payload.username })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${seconds}s`)
    .sign(key);
}

export async function verifyToken(token: string, secret: string): Promise<TokenPayload> {
  const key = new TextEncoder().encode(secret);
  const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
  if (!payload.sub || typeof payload.username !== "string") throw new Error("Token inválido");
  return { sub: payload.sub, username: payload.username };
}
