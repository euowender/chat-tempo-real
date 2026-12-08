export class PresenceRegistry {
  private byUser = new Map<number, Set<string>>();
  private byRoom = new Map<number, Set<number>>();
  private socketRoom = new Map<string, Set<number>>();

  addConnection(userId: number, socketId: string): void {
    let set = this.byUser.get(userId);
    if (!set) { set = new Set(); this.byUser.set(userId, set); }
    set.add(socketId);
  }
  removeConnection(userId: number, socketId: string): void {
    const set = this.byUser.get(userId);
    if (set) { set.delete(socketId); if (set.size === 0) this.byUser.delete(userId); }
    const rooms = this.socketRoom.get(socketId);
    if (rooms) {
      for (const roomId of rooms) this.leaveRoom(userId, socketId, roomId, true);
      this.socketRoom.delete(socketId);
    }
  }
  isOnline(userId: number): boolean { return (this.byUser.get(userId)?.size ?? 0) > 0; }
  connectionCount(userId: number): number { return this.byUser.get(userId)?.size ?? 0; }
  onlineUsers(): number[] { return [...this.byUser.keys()]; }

  joinRoom(userId: number, socketId: string, roomId: number): void {
    let users = this.byRoom.get(roomId);
    if (!users) { users = new Set(); this.byRoom.set(roomId, users); }
    users.add(userId);
    let rooms = this.socketRoom.get(socketId);
    if (!rooms) { rooms = new Set(); this.socketRoom.set(socketId, rooms); }
    rooms.add(roomId);
  }
  leaveRoom(userId: number, socketId: string, roomId: number, internal = false): void {
    const rooms = this.socketRoom.get(socketId);
    if (rooms) { rooms.delete(roomId); if (rooms.size === 0 && !internal) this.socketRoom.delete(socketId); }
    // só remove da sala se nenhum outro socket do usuário estiver nela
    let still = false;
    const sockets = this.byUser.get(userId);
    if (sockets) {
      for (const s of sockets) {
        if (s !== socketId && this.socketRoom.get(s)?.has(roomId)) { still = true; break; }
      }
    }
    if (!still) {
      const users = this.byRoom.get(roomId);
      if (users) { users.delete(userId); if (users.size === 0) this.byRoom.delete(roomId); }
    }
  }
  roomUsers(roomId: number): number[] { return [...(this.byRoom.get(roomId) ?? [])]; }
  socketsInRoom(roomId: number): string[] {
    const out: string[] = [];
    for (const [socketId, rooms] of this.socketRoom) if (rooms.has(roomId)) out.push(socketId);
    return out;
  }
}
