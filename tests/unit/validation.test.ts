import { describe, it, expect } from "vitest";
import { messageSchema, roomSchema, registerSchema, reactionSchema, parseLimit, parseBefore } from "../../src/domain/validation";
describe("validation", () => {
  it("mensagem vazia rejeitada", () => { expect(messageSchema.safeParse({content:"   "}).success).toBe(false); });
  it("mensagem longa rejeitada", () => { expect(messageSchema.safeParse({content:"a".repeat(2001)}).success).toBe(false); });
  it("mensagem válida aceita", () => { expect(messageSchema.safeParse({content:"olá"}).success).toBe(true); });
  it("nome de sala curto rejeitado", () => { expect(roomSchema.safeParse({name:"a"}).success).toBe(false); });
  it("nome de sala válido aceito", () => { expect(roomSchema.safeParse({name:"Geral"}).success).toBe(true); });
  it("registro com e-mail inválido rejeitado", () => { expect(registerSchema.safeParse({username:"ana",email:"x",password:"123456"}).success).toBe(false); });
  it("emoji fora da lista rejeitado", () => { expect(reactionSchema.safeParse({emoji:"💩"}).success).toBe(false); });
  it("emoji permitido aceito", () => { expect(reactionSchema.safeParse({emoji:"👍"}).success).toBe(true); });
  it("limit limitado a 100", () => { expect(parseLimit("500")).toBe(100); });
  it("limit inválido volta ao padrão", () => { expect(parseLimit("abc")).toBe(50); });
  it("before válido", () => { expect(parseBefore("42")).toBe(42); });
  it("before vazio é null", () => { expect(parseBefore(undefined)).toBeNull(); });
});
