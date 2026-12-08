import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "node:http";
import { randomUUID } from "node:crypto";
import { verifyToken } from "../domain/jwt";
import { PresenceRegistry } from "../domain/presence";
import { RateLimiter } from "../domain/token-bucket";
import { clientMessageSchema } from "./protocol";
import { MessagesService } from "../services/messages";
import { RoomsService } from "../services/rooms";
import { RoomsRepository } from "../repositories/rooms";
import { AppError } from "../domain/errors";
import type { Config } from "../config";

interface ClientState { id: string; userId: number; username: string; alive: boolean; }

export interface GatewayOptions { heartbeatMs?: number; typingMs?: number; }

export class WsGateway {
  private wss: WebSocketServer;
  private clients = new Map<string, { ws: WebSocket; state: ClientState }>();
  readonly presence = new PresenceRegistry();
  private limiter = new RateLimiter(5, 20);
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private typingTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    server: Server,
    private config: Config,
    private messages: MessagesService,
    private roomsService: RoomsService,
    private roomsRepo: RoomsRepository,
    private opts: GatewayOptions = {},
  ) {
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
    server.on("upgrade", async (req, socket, head) => {
      try {
        const url = new URL(req.url ?? "", "http://localhost");
        if (url.pathname !== "/ws") { socket.destroy(); return; }
        const token = url.searchParams.get("token") ?? "";
        const payload = await verifyToken(token, this.config.jwtSecret);
        this.wss.handleUpgrade(req, socket, head, (ws) => {
          this.onConnection(ws, Number(payload.sub), payload.username);
        });
      } catch {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
      }
    });
    const heartbeatMs = opts.heartbeatMs ?? 30000;
    this.heartbeatTimer = setInterval(() => {
      for (const { ws, state } of this.clients.values()) {
        if (!state.alive) { ws.terminate(); continue; }
        state.alive = false;
        try { ws.ping(); } catch { /* ignore */ }
      }
    }, heartbeatMs);
  }

  private send(ws: WebSocket, data: unknown): void {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
  }
  private sendError(ws: WebSocket, code: string, message: string): void {
    this.send(ws, { type: "error", code, message });
  }
  private broadcastRoom(roomId: number, data: unknown, excludeSocketId?: string): void {
    for (const socketId of this.presence.socketsInRoom(roomId)) {
      if (socketId === excludeSocketId) continue;
      const client = this.clients.get(socketId);
      if (client) this.send(client.ws, data);
    }
  }
  private broadcastPresence(roomId: number): void {
    const users = this.presence.roomUsers(roomId).map((id) => {
      const member = [...this.clients.values()].find((c) => c.state.userId === id);
      return { userId: id, username: member?.state.username ?? String(id) };
    });
    this.broadcastRoom(roomId, { type: "presence", roomId, users });
  }
  connectionCount(): number { return this.clients.size; }

  private onConnection(ws: WebSocket, userId: number, username: string): void {
    const id = randomUUID();
    const state: ClientState = { id, userId, username, alive: true };
    this.clients.set(id, { ws, state });
    this.presence.addConnection(userId, id);
    this.send(ws, { type: "connected", userId, username });

    ws.on("pong", () => { state.alive = true; });
    ws.on("message", (raw) => {
      state.alive = true;
      let parsed: unknown;
      try { parsed = JSON.parse(raw.toString()); } catch { this.sendError(ws, "invalid_json", "JSON inválido"); return; }
      const result = clientMessageSchema.safeParse(parsed);
      if (!result.success) { this.sendError(ws, "invalid_message", "Mensagem inválida"); return; }
      const msg = result.data;
      try {
        this.handle(ws, state, msg);
      } catch (err) {
        if (err instanceof AppError) this.sendError(ws, err.code, err.message);
        else this.sendError(ws, "internal_error", "Erro interno");
      }
    });
    ws.on("close", () => {
      const roomsBefore = new Set<number>();
      for (const socketId of [id]) {
        // captura salas antes de remover
        for (const roomId of this.roomsOfSocket(socketId)) roomsBefore.add(roomId);
      }
      this.presence.removeConnection(userId, id);
      this.clients.delete(id);
      for (const roomId of roomsBefore) this.broadcastPresence(roomId);
    });
    ws.on("error", () => { /* close cuidará da limpeza */ });
  }
  private roomsOfSocket(socketId: string): number[] {
    // PresenceRegistry não expõe diretamente; inferimos via salas conhecidas
    const out: number[] = [];
    // percorre salas via socketsInRoom é custoso; usamos um mapa auxiliar simples:
    return out.concat(this.socketRooms.get(socketId) ? [...this.socketRooms.get(socketId)!] : []);
  }
  private socketRooms = new Map<string, Set<number>>();

  private handle(ws: WebSocket, state: ClientState, msg: ReturnType<typeof clientMessageSchema.parse>): void {
    switch (msg.type) {
      case "ping": this.send(ws, { type: "pong" }); return;
      case "join": {
        this.roomsService.assertMember(msg.roomId, state.userId);
        this.presence.joinRoom(state.userId, state.id, msg.roomId);
        let set = this.socketRooms.get(state.id); if (!set) { set = new Set(); this.socketRooms.set(state.id, set); }
        set.add(msg.roomId);
        const { messages } = this.messages.history(msg.roomId, state.userId, null, 50);
        const members = this.roomsRepo.members(msg.roomId);
        this.send(ws, { type: "joined", roomId: msg.roomId, messages, members });
        this.broadcastPresence(msg.roomId);
        return;
      }
      case "leave": {
        this.presence.leaveRoom(state.userId, state.id, msg.roomId);
        this.socketRooms.get(state.id)?.delete(msg.roomId);
        this.send(ws, { type: "left", roomId: msg.roomId });
        this.broadcastPresence(msg.roomId);
        return;
      }
      case "message": {
        if (!this.limiter.tryConsume(state.userId)) { this.sendError(ws, "rate_limited", "Muitas mensagens; aguarde um instante"); return; }
        const view = this.messages.send(msg.roomId, state.userId, msg.content);
        this.broadcastRoom(msg.roomId, { type: "message", message: view });
        return;
      }
      case "typing": {
        this.roomsService.assertMember(msg.roomId, state.userId);
        const key = `${msg.roomId}:${state.userId}`;
        const existing = this.typingTimers.get(key);
        if (existing) clearTimeout(existing);
        this.broadcastRoom(msg.roomId, { type: "typing", roomId: msg.roomId, userId: state.userId, username: state.username }, state.id);
        const timer = setTimeout(() => {
          this.typingTimers.delete(key);
          this.broadcastRoom(msg.roomId, { type: "typing_stop", roomId: msg.roomId, userId: state.userId, username: state.username }, state.id);
        }, this.opts.typingMs ?? 3000);
        this.typingTimers.set(key, timer);
        return;
      }
      case "reaction": {
        const result = this.messages.react(msg.roomId, msg.messageId, state.userId, msg.emoji);
        this.broadcastRoom(msg.roomId, { type: "reaction", roomId: msg.roomId, messageId: msg.messageId, reactions: result.reactions });
        return;
      }
      case "read": {
        const result = this.messages.markRead(msg.roomId, state.userId, msg.messageId);
        this.broadcastRoom(msg.roomId, { type: "read", roomId: msg.roomId, userId: state.userId, messageId: msg.messageId }, state.id);
        this.send(ws, { type: "read_ack", ...result });
        return;
      }
    }
  }

  broadcastMessageEdited(roomId: number, view: unknown): void { this.broadcastRoom(roomId, { type: "message_edited", message: view }); }
  broadcastMessageDeleted(roomId: number, view: unknown): void { this.broadcastRoom(roomId, { type: "message_deleted", message: view }); }
  broadcastMessage(roomId: number, view: unknown): void { this.broadcastRoom(roomId, { type: "message", message: view }); }

  close(): Promise<void> {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    for (const t of this.typingTimers.values()) clearTimeout(t);
    for (const { ws } of this.clients.values()) { try { ws.close(1001, "shutdown"); } catch { /* ignore */ } }
    return new Promise((resolve) => this.wss.close(() => resolve()));
  }
}
