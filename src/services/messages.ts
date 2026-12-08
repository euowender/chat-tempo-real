import { MessagesRepository, type MessageView } from "../repositories/messages";
import { RoomsRepository } from "../repositories/rooms";
import { ReactionsRepository } from "../repositories/reactions";
import { ReadsRepository } from "../repositories/reads";
import { UsersRepository } from "../repositories/users";
import { forbidden, notFound, badRequest } from "../domain/errors";
import { canEdit } from "../domain/messages";
import { RoomsService } from "./rooms";

export class MessagesService {
  constructor(
    private messages: MessagesRepository,
    private rooms: RoomsRepository,
    private reactions: ReactionsRepository,
    private reads: ReadsRepository,
    private users: UsersRepository,
    private roomsService: RoomsService,
  ) {}
  private view(rowId: number): MessageView {
    const row = this.messages.findById(rowId)!;
    const author = this.users.findById(row.author_id);
    return this.messages.toView(row, author?.username ?? "desconhecido", this.reactions.aggregate(row.id));
  }
  send(roomId: number, authorId: number, content: string): MessageView {
    this.roomsService.assertMember(roomId, authorId);
    const row = this.messages.create(roomId, authorId, content);
    return this.view(row.id);
  }
  history(roomId: number, userId: number, before: number | null, limit: number): { messages: MessageView[]; nextCursor: number | null } {
    this.roomsService.assertAccess(roomId, userId);
    const rows = this.messages.history(roomId, before, limit);
    const views = rows.map((r) => this.view(r.id)).reverse();
    const nextCursor = rows.length === limit ? rows[rows.length - 1].id : null;
    return { messages: views, nextCursor };
  }
  edit(roomId: number, messageId: number, userId: number, content: string): MessageView {
    const row = this.messages.findById(messageId);
    if (!row || row.room_id !== roomId) throw notFound("Mensagem não encontrada");
    if (row.deleted_at) throw badRequest("message_deleted", "Mensagem excluída não pode ser editada");
    if (row.author_id !== userId) throw forbidden("Só o autor pode editar a mensagem");
    if (!canEdit(row.created_at)) throw badRequest("edit_window_expired", "Janela de edição de 15 minutos encerrada");
    this.messages.edit(messageId, content);
    return this.view(messageId);
  }
  remove(roomId: number, messageId: number, userId: number): MessageView {
    const row = this.messages.findById(messageId);
    if (!row || row.room_id !== roomId) throw notFound("Mensagem não encontrada");
    const room = this.rooms.findById(roomId)!;
    if (row.author_id !== userId && room.owner_id !== userId) throw forbidden("Sem permissão para excluir esta mensagem");
    this.messages.softDelete(messageId);
    return this.view(messageId);
  }
  react(roomId: number, messageId: number, userId: number, emoji: string) {
    this.roomsService.assertMember(roomId, userId);
    const row = this.messages.findById(messageId);
    if (!row || row.room_id !== roomId) throw notFound("Mensagem não encontrada");
    const { added } = this.reactions.toggle(messageId, userId, emoji);
    return { messageId, added, reactions: this.reactions.aggregate(messageId) };
  }
  markRead(roomId: number, userId: number, messageId: number) {
    this.roomsService.assertMember(roomId, userId);
    this.reads.markRead(roomId, userId, messageId);
    return { roomId, lastReadMessageId: this.reads.lastRead(roomId, userId), unreadCount: this.unread(roomId, userId) };
  }
  unread(roomId: number, userId: number): number {
    return this.messages.countUnread(roomId, userId, this.reads.lastRead(roomId, userId));
  }
}
