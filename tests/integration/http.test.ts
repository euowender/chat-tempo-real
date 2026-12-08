import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { makeServer } from "../helpers";
import type { RunningServer } from "../../src/server";

let running: RunningServer;
let ana: { token: string; user: { id: number } };
let bruno: { token: string; user: { id: number } };
let carla: { token: string; user: { id: number } };
let publicRoomId: number;
let privateRoomId: number;

beforeAll(async () => {
  running = await makeServer();
  const reg = async (username: string) => {
    const res = await request(running.server).post("/auth/register").send({ username, email: `${username}@example.com`, password: "senha123" });
    return res.body;
  };
  ana = await reg("ana"); bruno = await reg("bruno"); carla = await reg("carla");
});
afterAll(async () => { await running.close(); });

describe("auth HTTP", () => {
  it("registro retorna token e usuário", () => { expect(ana.token).toBeTruthy(); expect(ana.user.id).toBeGreaterThan(0); });
  it("username duplicado = 409", async () => { const r = await request(running.server).post("/auth/register").send({ username: "ana", email: "outra@example.com", password: "senha123" }); expect(r.status).toBe(409); expect(r.body.error.code).toBe("username_taken"); });
  it("e-mail duplicado = 409", async () => { const r = await request(running.server).post("/auth/register").send({ username: "ana2", email: "ana@example.com", password: "senha123" }); expect(r.status).toBe(409); expect(r.body.error.code).toBe("email_taken"); });
  it("login correto", async () => { const r = await request(running.server).post("/auth/login").send({ identifier: "ana", password: "senha123" }); expect(r.status).toBe(200); expect(r.body.token).toBeTruthy(); });
  it("login por e-mail", async () => { const r = await request(running.server).post("/auth/login").send({ identifier: "ana@example.com", password: "senha123" }); expect(r.status).toBe(200); });
  it("senha errada = 401", async () => { const r = await request(running.server).post("/auth/login").send({ identifier: "ana", password: "errada" }); expect(r.status).toBe(401); });
  it("me sem token = 401", async () => { const r = await request(running.server).get("/auth/me"); expect(r.status).toBe(401); });
  it("me com token retorna usuário", async () => { const r = await request(running.server).get("/auth/me").set("authorization", `Bearer ${ana.token}`); expect(r.status).toBe(200); expect(r.body.user.username).toBe("ana"); });
  it("registro inválido = 400 padronizado", async () => { const r = await request(running.server).post("/auth/register").send({ username: "x", email: "invalido", password: "123" }); expect(r.status).toBe(400); expect(r.body.error.code).toBe("validation_error"); });
});

describe("salas HTTP", () => {
  it("cria sala pública", async () => { const r = await request(running.server).post("/rooms").set("authorization", `Bearer ${ana.token}`).send({ name: "Geral" }); expect(r.status).toBe(201); publicRoomId = r.body.room.id; });
  it("cria sala privada", async () => { const r = await request(running.server).post("/rooms").set("authorization", `Bearer ${ana.token}`).send({ name: "Secreta", isPrivate: true }); expect(r.status).toBe(201); privateRoomId = r.body.room.id; });
  it("lista inclui públicas e minhas privadas", async () => { const r = await request(running.server).get("/rooms").set("authorization", `Bearer ${ana.token}`); expect(r.body.rooms.map((x: {id:number})=>x.id)).toContain(publicRoomId); expect(r.body.rooms.map((x: {id:number})=>x.id)).toContain(privateRoomId); });
  it("lista de terceiro não inclui privada alheia", async () => { const r = await request(running.server).get("/rooms").set("authorization", `Bearer ${bruno.token}`); expect(r.body.rooms.map((x: {id:number})=>x.id)).not.toContain(privateRoomId); });
  it("acesso a privada sem ser membro = 403", async () => { const r = await request(running.server).get(`/rooms/${privateRoomId}`).set("authorization", `Bearer ${bruno.token}`); expect(r.status).toBe(403); });
  it("entrar em privada sem convite = 403", async () => { const r = await request(running.server).post(`/rooms/${privateRoomId}/join`).set("authorization", `Bearer ${bruno.token}`); expect(r.status).toBe(403); });
  it("entrar em pública funciona", async () => { const r = await request(running.server).post(`/rooms/${publicRoomId}/join`).set("authorization", `Bearer ${bruno.token}`); expect(r.status).toBe(200); });
  it("dono adiciona membro por username", async () => { const r = await request(running.server).post(`/rooms/${privateRoomId}/members`).set("authorization", `Bearer ${ana.token}`).send({ username: "bruno" }); expect(r.status).toBe(201); });
  it("membro adicionado acessa privada", async () => { const r = await request(running.server).get(`/rooms/${privateRoomId}`).set("authorization", `Bearer ${bruno.token}`); expect(r.status).toBe(200); });
  it("não-dono não adiciona membro", async () => { const r = await request(running.server).post(`/rooms/${privateRoomId}/members`).set("authorization", `Bearer ${bruno.token}`).send({ username: "carla" }); expect(r.status).toBe(403); });
  it("adicionar usuário inexistente = 404", async () => { const r = await request(running.server).post(`/rooms/${privateRoomId}/members`).set("authorization", `Bearer ${ana.token}`).send({ username: "ninguem" }); expect(r.status).toBe(404); });
  it("lista membros", async () => { const r = await request(running.server).get(`/rooms/${privateRoomId}/members`).set("authorization", `Bearer ${ana.token}`); expect(r.body.members.map((m:{username:string})=>m.username).sort()).toEqual(["ana","bruno"]); });
  it("sala inexistente = 404", async () => { const r = await request(running.server).get("/rooms/99999").set("authorization", `Bearer ${ana.token}`); expect(r.status).toBe(404); });
  it("não-dono não exclui sala", async () => { const r = await request(running.server).delete(`/rooms/${publicRoomId}`).set("authorization", `Bearer ${bruno.token}`); expect(r.status).toBe(403); });
  it("sair da sala funciona", async () => { await request(running.server).post(`/rooms/${publicRoomId}/join`).set("authorization", `Bearer ${carla.token}`); const r = await request(running.server).post(`/rooms/${publicRoomId}/leave`).set("authorization", `Bearer ${carla.token}`); expect(r.status).toBe(204); });
  it("dono não pode sair da própria sala", async () => { const r = await request(running.server).post(`/rooms/${publicRoomId}/leave`).set("authorization", `Bearer ${ana.token}`); expect(r.status).toBe(400); });
});

describe("mensagens HTTP", () => {
  let firstMsgId: number;
  it("enviar via REST", async () => { const r = await request(running.server).post(`/rooms/${publicRoomId}/messages`).set("authorization", `Bearer ${ana.token}`).send({ content: "olá mundo" }); expect(r.status).toBe(201); firstMsgId = r.body.message.id; expect(r.body.message.content).toBe("olá mundo"); });
  it("não-membro não envia", async () => { const r = await request(running.server).post(`/rooms/${publicRoomId}/messages`).set("authorization", `Bearer ${carla.token}`).send({ content: "oi" }); expect(r.status).toBe(403); });
  it("mensagem vazia = 400", async () => { const r = await request(running.server).post(`/rooms/${publicRoomId}/messages`).set("authorization", `Bearer ${ana.token}`).send({ content: "  " }); expect(r.status).toBe(400); });
  it("histórico paginado sem duplicar nem pular", async () => {
    for (let i = 0; i < 5; i++) await request(running.server).post(`/rooms/${publicRoomId}/messages`).set("authorization", `Bearer ${ana.token}`).send({ content: `m${i}` });
    const page1 = await request(running.server).get(`/rooms/${publicRoomId}/messages?limit=3`).set("authorization", `Bearer ${ana.token}`);
    expect(page1.body.messages).toHaveLength(3);
    const page2 = await request(running.server).get(`/rooms/${publicRoomId}/messages?limit=3&before=${page1.body.nextCursor}`).set("authorization", `Bearer ${ana.token}`);
    const ids1 = page1.body.messages.map((m:{id:number})=>m.id);
    const ids2 = page2.body.messages.map((m:{id:number})=>m.id);
    expect(ids1.filter((id:number)=>ids2.includes(id))).toEqual([]);
    expect(Math.max(...ids2)).toBeLessThan(Math.min(...ids1));
  });
  it("limit máximo 100", async () => { const r = await request(running.server).get(`/rooms/${publicRoomId}/messages?limit=500`).set("authorization", `Bearer ${ana.token}`); expect(r.body.messages.length).toBeLessThanOrEqual(100); });
  it("editar própria mensagem", async () => { const r = await request(running.server).patch(`/rooms/${publicRoomId}/messages/${firstMsgId}`).set("authorization", `Bearer ${ana.token}`).send({ content: "editado" }); expect(r.status).toBe(200); expect(r.body.message.content).toBe("editado"); expect(r.body.message.edited).toBe(true); });
  it("editar mensagem de outro = 403", async () => { const r = await request(running.server).patch(`/rooms/${publicRoomId}/messages/${firstMsgId}`).set("authorization", `Bearer ${bruno.token}`).send({ content: "hack" }); expect(r.status).toBe(403); });
  it("edição fora da janela = erro", async () => {
    running.db.prepare("UPDATE messages SET created_at = datetime('now','-20 minutes') WHERE id=?").run(firstMsgId);
    const r = await request(running.server).patch(`/rooms/${publicRoomId}/messages/${firstMsgId}`).set("authorization", `Bearer ${ana.token}`).send({ content: "tarde" });
    expect(r.status).toBe(400); expect(r.body.error.code).toBe("edit_window_expired");
  });
  it("reação toggle adiciona e remove", async () => {
    const r1 = await request(running.server).post(`/rooms/${publicRoomId}/messages/${firstMsgId}/reactions`).set("authorization", `Bearer ${bruno.token}`).send({ emoji: "👍" });
    expect(r1.body.reactions).toEqual([{ emoji: "👍", count: 1, userIds: [bruno.user.id] }]);
    const r2 = await request(running.server).post(`/rooms/${publicRoomId}/messages/${firstMsgId}/reactions`).set("authorization", `Bearer ${bruno.token}`).send({ emoji: "👍" });
    expect(r2.body.reactions).toEqual([]);
  });
  it("emoji inválido = 400", async () => { const r = await request(running.server).post(`/rooms/${publicRoomId}/messages/${firstMsgId}/reactions`).set("authorization", `Bearer ${bruno.token}`).send({ emoji: "💩" }); expect(r.status).toBe(400); });
  it("não lidas contam e recibo zera", async () => {
    const before = await request(running.server).get(`/rooms/${publicRoomId}/unread`).set("authorization", `Bearer ${bruno.token}`);
    expect(before.body.unreadCount).toBeGreaterThan(0);
    const hist = await request(running.server).get(`/rooms/${publicRoomId}/messages?limit=1`).set("authorization", `Bearer ${bruno.token}`);
    const lastId = hist.body.messages[hist.body.messages.length-1].id;
    await request(running.server).post(`/rooms/${publicRoomId}/read`).set("authorization", `Bearer ${bruno.token}`).send({ messageId: lastId });
    const after = await request(running.server).get(`/rooms/${publicRoomId}/unread`).set("authorization", `Bearer ${bruno.token}`);
    expect(after.body.unreadCount).toBe(0);
  });
  it("soft-delete some com conteúdo no histórico", async () => {
    const created = await request(running.server).post(`/rooms/${publicRoomId}/messages`).set("authorization", `Bearer ${ana.token}`).send({ content: "apagar" });
    const id = created.body.message.id;
    const del = await request(running.server).delete(`/rooms/${publicRoomId}/messages/${id}`).set("authorization", `Bearer ${ana.token}`);
    expect(del.body.message.deleted).toBe(true); expect(del.body.message.content).toBeNull();
    const hist = await request(running.server).get(`/rooms/${publicRoomId}/messages?limit=5`).set("authorization", `Bearer ${ana.token}`);
    const found = hist.body.messages.find((m:{id:number})=>m.id===id);
    expect(found.deleted).toBe(true); expect(found.content).toBeNull();
  });
  it("dono da sala exclui mensagem de outro", async () => {
    const created = await request(running.server).post(`/rooms/${publicRoomId}/messages`).set("authorization", `Bearer ${bruno.token}`).send({ content: "do bruno" });
    const r = await request(running.server).delete(`/rooms/${publicRoomId}/messages/${created.body.message.id}`).set("authorization", `Bearer ${ana.token}`);
    expect(r.status).toBe(200); expect(r.body.message.deleted).toBe(true);
  });
  it("terceiro não exclui mensagem alheia", async () => {
    const created = await request(running.server).post(`/rooms/${publicRoomId}/messages`).set("authorization", `Bearer ${ana.token}`).send({ content: "da ana" });
    const r = await request(running.server).delete(`/rooms/${publicRoomId}/messages/${created.body.message.id}`).set("authorization", `Bearer ${bruno.token}`);
    expect(r.status).toBe(403);
  });
});

describe("operação", () => {
  it("health", async () => { const r = await request(running.server).get("/health"); expect(r.status).toBe(200); expect(r.body.status).toBe("ok"); expect(typeof r.body.uptimeSeconds).toBe("number"); });
  it("metrics", async () => { const r = await request(running.server).get("/metrics"); expect(r.status).toBe(200); expect(r.body.totalMessages).toBeGreaterThan(0); expect(r.body.rooms).toBeGreaterThan(0); });
  it("headers de segurança", async () => { const r = await request(running.server).get("/health"); expect(r.headers["x-content-type-options"]).toBe("nosniff"); expect(r.headers["x-request-id"]).toBeTruthy(); });
  it("rota desconhecida = 404 padronizado", async () => { const r = await request(running.server).get("/nada"); expect(r.status).toBe(404); expect(r.body.error.code).toBe("not_found"); });
  it("dono exclui sala", async () => { const r = await request(running.server).delete(`/rooms/${privateRoomId}`).set("authorization", `Bearer ${ana.token}`); expect(r.status).toBe(204); const check = await request(running.server).get(`/rooms/${privateRoomId}`).set("authorization", `Bearer ${ana.token}`); expect(check.status).toBe(404); });
});
