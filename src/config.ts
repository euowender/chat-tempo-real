import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  JWT_SECRET: z.string().min(8).default("dev-secret-change-me-please"),
  DATABASE_PATH: z.string().min(1).default("./data/chat.db"),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  JWT_EXPIRES_IN: z.string().default("7d"),
  NODE_ENV: z.string().default("development"),
});

export interface Config {
  port: number;
  jwtSecret: string;
  databasePath: string;
  corsOrigin: string;
  jwtExpiresIn: string;
  nodeEnv: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.parse(env);
  return {
    port: parsed.PORT,
    jwtSecret: parsed.JWT_SECRET,
    databasePath: parsed.DATABASE_PATH,
    corsOrigin: parsed.CORS_ORIGIN,
    jwtExpiresIn: parsed.JWT_EXPIRES_IN,
    nodeEnv: parsed.NODE_ENV,
  };
}

export function parseExpiresIn(value: string): number {
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const m = trimmed.match(/^(\d+)(s|m|h|d)$/);
  if (!m) throw new Error(`JWT_EXPIRES_IN inválido: ${value}`);
  const n = Number(m[1]);
  const unit = m[2];
  if (unit === "s") return n;
  if (unit === "m") return n * 60;
  if (unit === "h") return n * 3600;
  return n * 86400;
}
