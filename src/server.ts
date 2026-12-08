import http from "node:http";
import { loadConfig, type Config } from "./config";
import { openDb, type Db } from "./db";
import { createApp, type AppContext } from "./http/app";
import { WsGateway } from "./ws/gateway";

export interface RunningServer {
  server: http.Server;
  gateway: WsGateway;
  ctx: AppContext;
  db: Db;
  port: number;
  close: () => Promise<void>;
}

export async function startServer(config: Config, db?: Db): Promise<RunningServer> {
  const database = db ?? openDb(config.databasePath);
  const ctx = createApp(config, database);
  const server = http.createServer(ctx.app);
  const gateway = new WsGateway(server, config, ctx.messagesService, ctx.roomsService, ctx.roomsRepo);
  const hooks = (ctx.app as unknown as { locals: { hooks: Record<string, unknown> } }).locals.hooks;
  hooks.onMessage = (roomId: number, view: unknown) => gateway.broadcastMessage(roomId, view);
  hooks.onEdited = (roomId: number, view: unknown) => gateway.broadcastMessageEdited(roomId, view);
  hooks.onDeleted = (roomId: number, view: unknown) => gateway.broadcastMessageDeleted(roomId, view);
  hooks.metrics = () => ({ connections: gateway.connectionCount(), onlineUsers: gateway.presence.onlineUsers().length });

  await new Promise<void>((resolve) => server.listen(config.port, resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : config.port;

  const close = async (): Promise<void> => {
    await gateway.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try { database.close(); } catch { /* já fechado */ }
  };
  return { server, gateway, ctx, db: database, port, close };
}

async function main(): Promise<void> {
  const config = loadConfig();
  const running = await startServer(config);
  console.log(JSON.stringify({ level: "info", message: "servidor iniciado", port: running.port }));
  const shutdown = async (signal: string) => {
    console.log(JSON.stringify({ level: "info", message: "encerrando", signal }));
    await running.close();
    process.exit(0);
  };
  process.on("SIGTERM", () => { void shutdown("SIGTERM"); });
  process.on("SIGINT", () => { void shutdown("SIGINT"); });
}

if (require.main === module) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
