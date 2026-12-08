import { describe, it, expect } from "vitest";
import { canEdit } from "../../src/domain/messages";
import { parseExpiresIn } from "../../src/config";
describe("janela de edição", () => {
  it("dentro de 15 min pode editar", () => { const now=new Date(); const created=new Date(now.getTime()-5*60000).toISOString(); expect(canEdit(created, now)).toBe(true); });
  it("após 15 min não pode", () => { const now=new Date(); const created=new Date(now.getTime()-16*60000).toISOString(); expect(canEdit(created, now)).toBe(false); });
  it("exatamente 15 min pode", () => { const now=new Date(); const created=new Date(now.getTime()-15*60000).toISOString(); expect(canEdit(created, now)).toBe(true); });
});
describe("parseExpiresIn", () => {
  it("segundos", () => expect(parseExpiresIn("60s")).toBe(60));
  it("minutos", () => expect(parseExpiresIn("15m")).toBe(900));
  it("horas", () => expect(parseExpiresIn("1h")).toBe(3600));
  it("dias", () => expect(parseExpiresIn("7d")).toBe(604800));
  it("número puro", () => expect(parseExpiresIn("120")).toBe(120));
  it("inválido lança", () => expect(() => parseExpiresIn("x")).toThrow());
});
