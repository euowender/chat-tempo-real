import { describe, it, expect } from "vitest";
import { PresenceRegistry } from "../../src/domain/presence";
describe("presence", () => {
  it("usuário online após conectar", () => { const p=new PresenceRegistry(); p.addConnection(1,"s1"); expect(p.isOnline(1)).toBe(true); });
  it("multi-conexão conta uma vez na lista", () => { const p=new PresenceRegistry(); p.addConnection(1,"s1"); p.addConnection(1,"s2"); expect(p.onlineUsers()).toEqual([1]); expect(p.connectionCount(1)).toBe(2); });
  it("remover uma aba mantém online", () => { const p=new PresenceRegistry(); p.addConnection(1,"s1"); p.addConnection(1,"s2"); p.removeConnection(1,"s1"); expect(p.isOnline(1)).toBe(true); });
  it("remover todas fica offline", () => { const p=new PresenceRegistry(); p.addConnection(1,"s1"); p.removeConnection(1,"s1"); expect(p.isOnline(1)).toBe(false); });
  it("presença por sala", () => { const p=new PresenceRegistry(); p.addConnection(1,"s1"); p.addConnection(2,"s2"); p.joinRoom(1,"s1",10); p.joinRoom(2,"s2",10); expect(p.roomUsers(10).sort()).toEqual([1,2]); });
  it("sair da sala remove presença", () => { const p=new PresenceRegistry(); p.addConnection(1,"s1"); p.joinRoom(1,"s1",10); p.leaveRoom(1,"s1",10); expect(p.roomUsers(10)).toEqual([]); });
  it("desconectar remove das salas", () => { const p=new PresenceRegistry(); p.addConnection(1,"s1"); p.joinRoom(1,"s1",10); p.removeConnection(1,"s1"); expect(p.roomUsers(10)).toEqual([]); });
  it("socketsInRoom lista sockets", () => { const p=new PresenceRegistry(); p.addConnection(1,"s1"); p.joinRoom(1,"s1",10); expect(p.socketsInRoom(10)).toEqual(["s1"]); });
});
