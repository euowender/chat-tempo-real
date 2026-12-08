import WebSocket from "ws";
import { startServer, type RunningServer } from "../src/server";
import { loadConfig } from "../src/config";
import { openDb } from "../src/db";

export async function makeServer(): Promise<RunningServer> {
  const config = loadConfig({ PORT: "0", JWT_SECRET: "test-secret-123456", DATABASE_PATH: ":memory:", NODE_ENV: "test", JWT_EXPIRES_IN: "1h" });
  return startServer(config, openDb(":memory:"));
}

export async function registerUser(port: number, username: string) {
  const res = await fetch(`http://127.0.0.1:${port}/auth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, email: `${username}@example.com`, password: "senha123" }) });
  const body = (await res.json()) as { token: string; user: { id: number; username: string } };
  return { ...body, status: res.status };
}

export function wsConnect(port: number, token: string): Promise<{ ws: WebSocket; messages: Record<string, unknown>[]; waitFor: (pred: (m: Record<string, unknown>) => boolean, timeout?: number) => Promise<Record<string, unknown>> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
    const messages: Record<string, unknown>[] = [];
    const waiters: { pred: (m: Record<string, unknown>) => boolean; resolve: (m: Record<string, unknown>) => void }[] = [];
    ws.on("message", (raw) => {
      const m = JSON.parse(raw.toString()) as Record<string, unknown>;
      messages.push(m);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].pred(m)) { waiters[i].resolve(m); waiters.splice(i, 1); }
      }
    });
    ws.on("error", reject);
    ws.on("open", () => {
      resolve({
        ws, messages,
        waitFor: (pred, timeout = 5000) => new Promise((res, rej) => {
          const found = messages.find(pred);
          if (found) { res(found); return; }
          const timer = setTimeout(() => rej(new Error("timeout aguardando mensagem WS")), timeout);
          waiters.push({ pred, resolve: (m) => { clearTimeout(timer); res(m); } });
        }),
      });
    });
  });
}
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
