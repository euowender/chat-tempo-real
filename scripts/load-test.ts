import WebSocket from "ws";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "../src/server";
import { loadConfig } from "../src/config";

const CLIENTS = Number(process.env.LOAD_CLIENTS ?? 30);
const MESSAGES_PER_CLIENT = Number(process.env.LOAD_MESSAGES ?? 3);
const P95_CEILING_MS = Number(process.env.LOAD_P95_CEILING_MS ?? 2000);

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chat-load-"));
  const config = loadConfig({ ...process.env, PORT: "0", JWT_SECRET: "load-test-secret-123", DATABASE_PATH: path.join(dir, "chat.db"), NODE_ENV: "test" });
  const running = await startServer(config);
  const base = `http://127.0.0.1:${running.port}`;
  try {
    const tokens: string[] = [];
    for (let i = 0; i < CLIENTS; i++) {
      const res = await fetch(`${base}/auth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: `load${i}`, email: `load${i}@example.com`, password: "senha123" }) });
      if (!res.ok) throw new Error(`register ${i} falhou: ${res.status}`);
      tokens.push(((await res.json()) as { token: string }).token);
    }
    const roomRes = await fetch(`${base}/rooms`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tokens[0]}` }, body: JSON.stringify({ name: "Sala de carga" }) });
    const roomId = ((await roomRes.json()) as { room: { id: number } }).room.id;
    for (let i = 1; i < CLIENTS; i++) {
      await fetch(`${base}/rooms/${roomId}/join`, { method: "POST", headers: { authorization: `Bearer ${tokens[i]}` } });
    }

    const latencies: number[] = [];
    let received = 0;
    const expected = CLIENTS * MESSAGES_PER_CLIENT * CLIENTS; // cada mensagem chega a todos na sala
    const sockets: WebSocket[] = [];
    const joined = new Promise<void>((resolve) => {
      let count = 0;
      for (let i = 0; i < CLIENTS; i++) {
        const ws = new WebSocket(`ws://127.0.0.1:${running.port}/ws?token=${tokens[i]}`);
        sockets.push(ws);
        ws.on("open", () => ws.send(JSON.stringify({ type: "join", roomId })));
        ws.on("message", (raw) => {
          const msg = JSON.parse(raw.toString()) as { type: string; message?: { content: string } };
          if (msg.type === "joined") { count++; if (count === CLIENTS) resolve(); }
          if (msg.type === "message" && msg.message) {
            received++;
            const sentAt = Number(msg.message.content.split(":")[1]);
            if (Number.isFinite(sentAt)) latencies.push(Date.now() - sentAt);
          }
        });
      }
    });
    await joined;
    // envia em ondas respeitando o rate limit (rajada 5)
    for (let round = 0; round < MESSAGES_PER_CLIENT; round++) {
      for (let i = 0; i < CLIENTS; i++) {
        sockets[i].send(JSON.stringify({ type: "message", roomId, content: `msg:${Date.now()}:c${i}r${round}` }));
      }
      await wait(150);
    }
    const deadline = Date.now() + 15000;
    while (received < expected && Date.now() < deadline) await wait(100);

    const delivery = expected === 0 ? 100 : (received / expected) * 100;
    latencies.sort((a, b) => a - b);
    const p50 = percentile(latencies, 50);
    const p95 = percentile(latencies, 95);
    console.log(JSON.stringify({ clients: CLIENTS, messagesPerClient: MESSAGES_PER_CLIENT, expected, received, deliveryPercent: Number(delivery.toFixed(2)), p50Ms: p50, p95Ms: p95, p95CeilingMs: P95_CEILING_MS }, null, 2));
    for (const ws of sockets) ws.close();
    if (delivery < 100) { console.error("FALHA: entrega abaixo de 100%"); process.exitCode = 1; }
    if (p95 > P95_CEILING_MS) { console.error(`FALHA: p95 ${p95}ms acima do teto ${P95_CEILING_MS}ms`); process.exitCode = 1; }
  } finally {
    await running.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
main().catch((err) => { console.error(err); process.exit(1); });
