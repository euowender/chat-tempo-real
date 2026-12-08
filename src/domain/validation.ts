import { z } from "zod";

export const ALLOWED_EMOJIS = ["👍", "❤️", "😂", "🎉", "👀", "🔥"] as const;

export const registerSchema = z.object({
  username: z.string().trim().min(3).max(30).regex(/^[a-zA-Z0-9_.-]+$/, "username inválido"),
  email: z.string().trim().email().max(254),
  password: z.string().min(6).max(128),
});
export const loginSchema = z.object({
  identifier: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(128),
});
export const roomSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional().default(""),
  isPrivate: z.boolean().optional().default(false),
});
export const messageSchema = z.object({
  content: z.string().trim().min(1, "mensagem vazia").max(2000, "mensagem muito longa"),
});
export const reactionSchema = z.object({
  emoji: z.enum(ALLOWED_EMOJIS),
});
export const addMemberSchema = z.object({ username: z.string().trim().min(1) });
export const readSchema = z.object({ messageId: z.number().int().positive() });

export function parseLimit(raw: unknown): number {
  const n = Number(raw ?? 50);
  if (!Number.isFinite(n) || n <= 0) return 50;
  return Math.min(Math.floor(n), 100);
}
export function parseBefore(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}
