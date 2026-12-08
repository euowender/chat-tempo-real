import express, { type Request, type Response, type NextFunction } from "express";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { ZodError } from "zod";
import type { Config } from "../config";
import type { Db } from "../db";
import { UsersRepository } from "../repositories/users";
import { RoomsRepository } from "../repositories/rooms";
import { MessagesRepository } from "../repositories/messages";
import { ReactionsRepository } from "../repositories/reactions";
import { ReadsRepository } from "../repositories/reads";
import { AuthService } from "../services/auth";
import { RoomsService, roomView } from "../services/rooms";
import { MessagesService } from "../services/messages";
import { verifyToken } from "../domain/jwt";
import { AppError, unauthorized } from "../domain/errors";
import { registerSchema, loginSchema, roomSchema, messageSchema, reactionSchema, addMemberSchema, readSchema, parseLimit, parseBefore } from "../domain/validation";

export interface AppContext {
  app: express.Express;
  users: UsersRepository;
  roomsRepo: RoomsRepository;
  messagesRepo: MessagesRepository;
  auth: AuthService;
  roomsService: RoomsService;
  messagesService: MessagesService;
  startedAt: number;
}

export interface AuthedRequest extends Request { user?: { id: number; username: string }; requestId?: string; }

export function createApp(config: Config, db: Db): AppContext {
  const users = new UsersRepository(db);
  const roomsRepo = new RoomsRepository(db);
  const messagesRepo = new MessagesRepository(db);
  const reactionsRepo = new ReactionsRepository(db);
  const readsRepo = new ReadsRepository(db);
  const auth = new AuthService(users, config);
  const roomsService = new RoomsService(roomsRepo, users);
  const messagesService = new MessagesService(messagesRepo, roomsRepo, reactionsRepo, readsRepo, users, roomsService);
  const startedAt = Date.now();

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

  app.use((req: AuthedRequest, res: Response, next: NextFunction) => {
    const requestId = (req.headers["x-request-id"] as string) || randomUUID();
    req.requestId = requestId;
    res.setHeader("x-request-id", requestId);
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("x-frame-options", "DENY");
    res.setHeader("referrer-policy", "no-referrer");
    const origin = req.headers.origin;
    if (origin && (config.corsOrigin === "*" || config.corsOrigin.split(",").map((s) => s.trim()).includes(origin))) {
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("access-control-allow-headers", "content-type, authorization");
      res.setHeader("access-control-allow-methods", "GET,POST,PATCH,DELETE,OPTIONS");
    }
    if (req.method === "OPTIONS") { res.status(204).end(); return; }
    const start = Date.now();
    res.on("finish", () => {
      if (config.nodeEnv !== "test") {
        console.log(JSON.stringify({ ts: new Date().toISOString(), requestId, method: req.method, path: req.path, status: res.statusCode, ms: Date.now() - start }));
      }
    });
    next();
  });

  const requireAuth = async (req: AuthedRequest, _res: Response, next: NextFunction) => {
    try {
      const header = req.headers.authorization ?? "";
      const token = header.startsWith("Bearer ") ? header.slice(7) : "";
      if (!token) throw unauthorized("Token ausente");
      const payload = await verifyToken(token, config.jwtSecret);
      req.user = { id: Number(payload.sub), username: payload.username };
      next();
    } catch { next(unauthorized("Token inválido ou expirado")); }
  };

  const wrap = (fn: (req: AuthedRequest, res: Response) => Promise<void> | void) =>
    (req: AuthedRequest, res: Response, next: NextFunction) => { Promise.resolve(fn(req, res)).catch(next); };

  // Gateway hook set later by server
  const hooks: { onMessage?: (roomId: number, view: unknown) => void; onEdited?: (roomId: number, view: unknown) => void; onDeleted?: (roomId: number, view: unknown) => void; metrics?: () => { connections: number; onlineUsers: number } } = {};
  (app as unknown as { locals: Record<string, unknown> }).locals.hooks = hooks;

  app.get("/health", (_req, res) => { res.json({ status: "ok", uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) }); });
  app.get("/metrics", (_req, res) => {
    const m = hooks.metrics ? hooks.metrics() : { connections: 0, onlineUsers: 0 };
    res.json({ connections: m.connections, onlineUsers: m.onlineUsers, totalMessages: messagesRepo.countAll(), rooms: roomsRepo.count(), uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) });
  });

  app.post("/auth/register", wrap(async (req, res) => {
    const body = registerSchema.parse(req.body);
    const result = await auth.register(body.username, body.email, body.password);
    res.status(201).json(result);
  }));
  app.post("/auth/login", wrap(async (req, res) => {
    const body = loginSchema.parse(req.body);
    const result = await auth.login(body.identifier, body.password);
    res.json(result);
  }));
  app.get("/auth/me", requireAuth, wrap(async (req, res) => {
    const user = users.findById(req.user!.id);
    if (!user) throw unauthorized();
    res.json({ user: { id: user.id, username: user.username, email: user.email } });
  }));

  app.post("/rooms", requireAuth, wrap(async (req, res) => {
    const body = roomSchema.parse(req.body);
    const room = roomsService.create(req.user!.id, body.name, body.description, body.isPrivate);
    res.status(201).json({ room });
  }));
  app.get("/rooms", requireAuth, wrap(async (req, res) => {
    const list = roomsRepo.listVisible(req.user!.id).map((r) => roomView(r, messagesService.unread(r.id, req.user!.id), roomsRepo.members(r.id).length));
    res.json({ rooms: list });
  }));
  app.get("/rooms/:id", requireAuth, wrap(async (req, res) => {
    const room = roomsService.assertAccess(Number(req.params.id), req.user!.id);
    res.json({ room: roomView(room, messagesService.unread(room.id, req.user!.id), roomsRepo.members(room.id).length) });
  }));
  app.delete("/rooms/:id", requireAuth, wrap(async (req, res) => {
    roomsService.deleteRoom(Number(req.params.id), req.user!.id);
    res.status(204).end();
  }));
  app.post("/rooms/:id/join", requireAuth, wrap(async (req, res) => {
    const room = roomsService.join(Number(req.params.id), req.user!.id);
    res.json({ room });
  }));
  app.post("/rooms/:id/leave", requireAuth, wrap(async (req, res) => {
    roomsService.leave(Number(req.params.id), req.user!.id);
    res.status(204).end();
  }));
  app.get("/rooms/:id/members", requireAuth, wrap(async (req, res) => {
    res.json({ members: roomsService.members(Number(req.params.id), req.user!.id) });
  }));
  app.post("/rooms/:id/members", requireAuth, wrap(async (req, res) => {
    const body = addMemberSchema.parse(req.body);
    const member = roomsService.addMember(Number(req.params.id), req.user!.id, body.username);
    res.status(201).json({ member });
  }));

  app.get("/rooms/:id/messages", requireAuth, wrap(async (req, res) => {
    const result = messagesService.history(Number(req.params.id), req.user!.id, parseBefore(req.query.before), parseLimit(req.query.limit));
    res.json(result);
  }));
  app.post("/rooms/:id/messages", requireAuth, wrap(async (req, res) => {
    const body = messageSchema.parse(req.body);
    const view = messagesService.send(Number(req.params.id), req.user!.id, body.content);
    hooks.onMessage?.(Number(req.params.id), view);
    res.status(201).json({ message: view });
  }));
  app.patch("/rooms/:id/messages/:messageId", requireAuth, wrap(async (req, res) => {
    const body = messageSchema.parse(req.body);
    const view = messagesService.edit(Number(req.params.id), Number(req.params.messageId), req.user!.id, body.content);
    hooks.onEdited?.(Number(req.params.id), view);
    res.json({ message: view });
  }));
  app.delete("/rooms/:id/messages/:messageId", requireAuth, wrap(async (req, res) => {
    const view = messagesService.remove(Number(req.params.id), Number(req.params.messageId), req.user!.id);
    hooks.onDeleted?.(Number(req.params.id), view);
    res.json({ message: view });
  }));
  app.post("/rooms/:id/messages/:messageId/reactions", requireAuth, wrap(async (req, res) => {
    const body = reactionSchema.parse(req.body);
    const result = messagesService.react(Number(req.params.id), Number(req.params.messageId), req.user!.id, body.emoji);
    res.json(result);
  }));
  app.get("/rooms/:id/unread", requireAuth, wrap(async (req, res) => {
    roomsService.assertAccess(Number(req.params.id), req.user!.id);
    res.json({ roomId: Number(req.params.id), unreadCount: messagesService.unread(Number(req.params.id), req.user!.id) });
  }));
  app.post("/rooms/:id/read", requireAuth, wrap(async (req, res) => {
    const body = readSchema.parse(req.body);
    res.json(messagesService.markRead(Number(req.params.id), req.user!.id, body.messageId));
  }));

  const publicDir = path.resolve(__dirname, "..", "..", "public");
  app.use(express.static(publicDir));

  app.use((_req, res) => { res.status(404).json({ error: { code: "not_found", message: "Rota não encontrada" } }); });
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) { res.status(400).json({ error: { code: "validation_error", message: err.issues.map((i) => i.message).join("; ") } }); return; }
    if (err instanceof AppError) { res.status(err.status).json({ error: { code: err.code, message: err.message } }); return; }
    console.error(JSON.stringify({ level: "error", message: err instanceof Error ? err.message : String(err) }));
    res.status(500).json({ error: { code: "internal_error", message: "Erro interno" } });
  });

  return { app, users, roomsRepo, messagesRepo, auth, roomsService, messagesService, startedAt };
}
