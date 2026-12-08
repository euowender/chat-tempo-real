import { RoomsRepository, type RoomRow } from "../repositories/rooms";
import { UsersRepository } from "../repositories/users";
import { forbidden, notFound, badRequest } from "../domain/errors";

export function roomView(r: RoomRow, unreadCount = 0, memberCount = 0) {
  return { id: r.id, name: r.name, description: r.description, isPrivate: r.is_private === 1, ownerId: r.owner_id, createdAt: r.created_at, unreadCount, memberCount };
}

export class RoomsService {
  constructor(private rooms: RoomsRepository, private users: UsersRepository) {}
  create(userId: number, name: string, description: string, isPrivate: boolean) {
    const room = this.rooms.create(name, description, isPrivate, userId);
    return roomView(room, 0, 1);
  }
  getRoom(roomId: number): RoomRow {
    const room = this.rooms.findById(roomId);
    if (!room) throw notFound("Sala não encontrada");
    return room;
  }
  assertAccess(roomId: number, userId: number): RoomRow {
    const room = this.getRoom(roomId);
    if (room.is_private === 1 && !this.rooms.isMember(roomId, userId)) throw forbidden("Sala privada: você não é membro");
    return room;
  }
  assertMember(roomId: number, userId: number): RoomRow {
    const room = this.assertAccess(roomId, userId);
    if (!this.rooms.isMember(roomId, userId)) throw forbidden("Você não é membro desta sala");
    return room;
  }
  join(roomId: number, userId: number) {
    const room = this.getRoom(roomId);
    if (room.is_private === 1 && !this.rooms.isMember(roomId, userId)) throw forbidden("Sala privada: peça ao dono para adicionar você");
    this.rooms.addMember(roomId, userId);
    return roomView(room);
  }
  leave(roomId: number, userId: number) {
    const room = this.getRoom(roomId);
    if (room.owner_id === userId) throw badRequest("owner_cannot_leave", "O dono não pode sair; exclua a sala");
    this.rooms.removeMember(roomId, userId);
  }
  deleteRoom(roomId: number, userId: number) {
    const room = this.getRoom(roomId);
    if (room.owner_id !== userId) throw forbidden("Só o dono pode excluir a sala");
    this.rooms.delete(roomId);
  }
  addMember(roomId: number, requesterId: number, username: string) {
    const room = this.getRoom(roomId);
    if (room.owner_id !== requesterId) throw forbidden("Só o dono pode adicionar membros");
    const target = this.users.findByUsername(username);
    if (!target) throw notFound("Usuário não encontrado");
    this.rooms.addMember(roomId, target.id);
    return { id: target.id, username: target.username };
  }
  members(roomId: number, userId: number) {
    this.assertAccess(roomId, userId);
    return this.rooms.members(roomId);
  }
}
