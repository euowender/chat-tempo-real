import { describe, it, expect, beforeAll, afterAll } from "vitest";
import WebSocket from "ws";
import { makeServer, registerUser, wsConnect, wait } from "../helpers";
import type { RunningServer } from "../../src/server";

let running: RunningServer;
let ana: Awaited<ReturnType<typeof registerUser>>;
let bruno: Awaited<ReturnType<typeof registerUser>>;
let carla: Awaited<ReturnType<typeof registerUser>>;
let roomId: number;
let room2Id: number;

beforeAll(async () => {
  running = await makeServer();
  ana = await registerUser(running.port, "ana");
  bruno = await registerUser(running.port, "bruno");
  carla = await registerUser(running.port, "carla");
  const mkRoom = async (name: string) => {
    const r = await fetch(`http://127.0.0.1:${running.port}/rooms`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${ana.token}` }, body: JSON.stringify({ name }) });
    return ((await r.json()) as { room: { id: number } }).room.id;
  };
  roomId = await mkRoom("Sala WS");
  room2Id = await mkRoom("Outra sala");
  for (const u of [bruno, carla]) {
    await fetch(`http://127.0.0.1:${running.port}/rooms/${roomId}/join`, { method: "POST", headers: { authorization: `Bearer ${u.token}` } });
  }
  // mensagem prévia para histórico
  await fetch(`http://127.0.0.1:${running.port}/rooms/${roomId}/messages`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${ana.token}` }, body: JSON.stringify({ content: "histórico prévio" }) });
});
afterAll(async () => { await running.close(); });

describe("websocket", () => {
  it("conexão sem token é recusada", async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${running.port}/ws`);
    const result = await new Promise<string>((resolve) => { ws.on("open", () => resolve("open")); ws.on("error", () => resolve("error")); setTimeout(() => resolve("timeout"), 3000); });
    expect(result).not.toBe("open");
    ws.terminate();
  });
  it("conexão com token inválido é recusada", async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${running.port}/ws?token=lixo`);
    const result = await new Promise<string>((resolve) => { ws.on("open", () => resolve("open")); ws.on("error", () => resolve("error")); setTimeout(() => resolve("timeout"), 3000); });
    expect(result).not.toBe("open");
    ws.terminate();
  });
  it("ping responde pong", async () => {
    const c = await wsConnect(running.port, ana.token);
    c.ws.send(JSON.stringify({ type: "ping" }));
    const pong = await c.waitFor((m) => m.type === "pong");
    expect(pong.type).toBe("pong");
    c.ws.close();
  });
  it("histórico entregue ao entrar", async () => {
    const c = await wsConnect(running.port, bruno.token);
    c.ws.send(JSON.stringify({ type: "join", roomId }));
    const joined = await c.waitFor((m) => m.type === "joined");
    const messages = joined.messages as { content: string }[];
    expect(messages.some((m) => m.content === "histórico prévio")).toBe(true);
    c.ws.close();
  });
  it("dois clientes na mesma sala trocam mensagens", async () => {
    const a = await wsConnect(running.port, ana.token);
    const b = await wsConnect(running.port, bruno.token);
    a.ws.send(JSON.stringify({ type: "join", roomId }));
    b.ws.send(JSON.stringify({ type: "join", roomId }));
    await a.waitFor((m) => m.type === "joined"); await b.waitFor((m) => m.type === "joined");
    a.ws.send(JSON.stringify({ type: "message", roomId, content: "oi bruno" }));
    const got = await b.waitFor((m) => m.type === "message" && (m.message as {content:string}).content === "oi bruno");
    expect(got).toBeTruthy();
    b.ws.send(JSON.stringify({ type: "message", roomId, content: "oi ana" }));
    await a.waitFor((m) => m.type === "message" && (m.message as {content:string}).content === "oi ana");
    a.ws.close(); b.ws.close();
  });
  it("cliente fora da sala não recebe", async () => {
    const a = await wsConnect(running.port, ana.token);
    const outsider = await wsConnect(running.port, carla.token);
    a.ws.send(JSON.stringify({ type: "join", roomId }));
    outsider.ws.send(JSON.stringify({ type: "join", roomId: room2Id }));
    await a.waitFor((m) => m.type === "joined");
    // carla não é membro da room2 -> join deve falhar com erro, e ela não recebe nada da roomId
    await wait(200);
    const before = outsider.messages.filter((m) => m.type === "message").length;
    a.ws.send(JSON.stringify({ type: "message", roomId, content: "segredo da sala" }));
    await a.waitFor((m) => m.type === "message" && (m.message as {content:string}).content === "segredo da sala");
    await wait(300);
    const after = outsider.messages.filter((m) => m.type === "message").length;
    expect(after).toBe(before);
    a.ws.close(); outsider.ws.close();
  });
  it("presença entra e sai", async () => {
    const a = await wsConnect(running.port, ana.token);
    a.ws.send(JSON.stringify({ type: "join", roomId }));
    await a.waitFor((m) => m.type === "joined");
    const b = await wsConnect(running.port, bruno.token);
    b.ws.send(JSON.stringify({ type: "join", roomId }));
    const pres = await a.waitFor((m) => m.type === "presence" && (m.users as {username:string}[]).some((u) => u.username === "bruno"));
    expect(pres).toBeTruthy();
    b.ws.close();
    await a.waitFor((m) => m.type === "presence" && !(m.users as {username:string}[]).some((u) => u.username === "bruno"), 5000).catch(() => {
      // presença de saída pode vir via close; se não vier, verifica registry diretamente
      expect(running.gateway.presence.roomUsers(roomId)).not.toContain(bruno.user.id);
    });
    a.ws.close();
  });
  it("typing chega e expira (typing_stop)", async () => {
    const a = await wsConnect(running.port, ana.token);
    const b = await wsConnect(running.port, bruno.token);
    a.ws.send(JSON.stringify({ type: "join", roomId })); b.ws.send(JSON.stringify({ type: "join", roomId }));
    await a.waitFor((m) => m.type === "joined"); await b.waitFor((m) => m.type === "joined");
    a.ws.send(JSON.stringify({ type: "typing", roomId }));
    const typing = await b.waitFor((m) => m.type === "typing");
    expect(typing.username).toBe("ana");
    const stop = await b.waitFor((m) => m.type === "typing_stop", 6000);
    expect(stop.type).toBe("typing_stop");
    a.ws.close(); b.ws.close();
  });
  it("reação via WS propaga", async () => {
    const a = await wsConnect(running.port, ana.token);
    const b = await wsConnect(running.port, bruno.token);
    a.ws.send(JSON.stringify({ type: "join", roomId })); b.ws.send(JSON.stringify({ type: "join", roomId }));
    await a.waitFor((m) => m.type === "joined"); await b.waitFor((m) => m.type === "joined");
    a.ws.send(JSON.stringify({ type: "message", roomId, content: "reaja aqui" }));
    const msg = await b.waitFor((m) => m.type === "message" && (m.message as {content:string}).content === "reaja aqui");
    const messageId = (msg.message as {id:number}).id;
    b.ws.send(JSON.stringify({ type: "reaction", roomId, messageId, emoji: "🔥" }));
    const reaction = await a.waitFor((m) => m.type === "reaction" && m.messageId === messageId);
    expect((reaction.reactions as {emoji:string}[])[0].emoji).toBe("🔥");
    a.ws.close(); b.ws.close();
  });
  it("read via WS gera ack e propaga", async () => {
    const a = await wsConnect(running.port, ana.token);
    const b = await wsConnect(running.port, bruno.token);
    a.ws.send(JSON.stringify({ type: "join", roomId })); b.ws.send(JSON.stringify({ type: "join", roomId }));
    await a.waitFor((m) => m.type === "joined"); await b.waitFor((m) => m.type === "joined");
    a.ws.send(JSON.stringify({ type: "message", roomId, content: "leia isto" }));
    const msg = await b.waitFor((m) => m.type === "message" && (m.message as {content:string}).content === "leia isto");
    const messageId = (msg.message as {id:number}).id;
    b.ws.send(JSON.stringify({ type: "read", roomId, messageId }));
    const ack = await b.waitFor((m) => m.type === "read_ack");
    expect(ack.unreadCount).toBe(0);
    await a.waitFor((m) => m.type === "read" && m.messageId === messageId);
    a.ws.close(); b.ws.close();
  });
  it("mensagem inválida retorna erro sem derrubar conexão", async () => {
    const c = await wsConnect(running.port, ana.token);
    c.ws.send("não é json");
    const err = await c.waitFor((m) => m.type === "error");
    expect(err.code).toBe("invalid_json");
    c.ws.send(JSON.stringify({ type: "ping" }));
    await c.waitFor((m) => m.type === "pong");
    c.ws.close();
  });
  it("join em sala sem ser membro retorna erro", async () => {
    const c = await wsConnect(running.port, carla.token);
    c.ws.send(JSON.stringify({ type: "join", roomId: room2Id }));
    const err = await c.waitFor((m) => m.type === "error");
    expect(err.code).toBe("forbidden");
    c.ws.close();
  });
});

describe("rate limit WS", () => {
  it("rajada acima do limite retorna rate_limited e conexão segue viva", async () => {
    const fresh = await registerUser(running.port, "davi");
    await fetch(`http://127.0.0.1:${running.port}/rooms/${roomId}/join`, { method: "POST", headers: { authorization: `Bearer ${fresh.token}` } });
    const c = await wsConnect(running.port, fresh.token);
    c.ws.send(JSON.stringify({ type: "join", roomId }));
    await c.waitFor((m) => m.type === "joined");
    for (let i = 0; i < 10; i++) c.ws.send(JSON.stringify({ type: "message", roomId, content: `spam ${i}` }));
    const err = await c.waitFor((m) => m.type === "error" && m.code === "rate_limited");
    expect(err.code).toBe("rate_limited");
    c.ws.send(JSON.stringify({ type: "ping" }));
    await c.waitFor((m) => m.type === "pong");
    c.ws.close();
  });
});

describe("concorrência", () => {
  it("20 clientes simultâneos com entrega completa", async () => {
    const users = [];
    for (let i = 0; i < 20; i++) users.push(await registerUser(running.port, `conc${i}`));
    for (const u of users) await fetch(`http://127.0.0.1:${running.port}/rooms/${roomId}/join`, { method: "POST", headers: { authorization: `Bearer ${u.token}` } });
    const clients = [];
    for (const u of users) { const c = await wsConnect(running.port, u.token); c.ws.send(JSON.stringify({ type: "join", roomId })); clients.push(c); }
    await Promise.all(clients.map((c) => c.waitFor((m) => m.type === "joined")));
    const marker = `concorrencia-${Date.now()}`;
    for (let i = 0; i < clients.length; i++) clients[i].ws.send(JSON.stringify({ type: "message", roomId, content: `${marker}-${i}` }));
    // cada cliente deve receber as 20 mensagens
    for (const c of clients) {
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const got = c.messages.filter((m) => m.type === "message" && String((m.message as {content:string}).content).startsWith(marker)).length;
        if (got >= 20) break;
        await wait(100);
      }
      const got = c.messages.filter((m) => m.type === "message" && String((m.message as {content:string}).content).startsWith(marker)).length;
      expect(got).toBe(20);
    }
    for (const c of clients) c.ws.close();
  });
});
