import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword } from "../../src/domain/password";
describe("password", () => {
  it("hash e verificação corretos", () => { const h = hashPassword("senha123"); expect(verifyPassword("senha123", h)).toBe(true); });
  it("senha errada falha", () => { const h = hashPassword("senha123"); expect(verifyPassword("outra", h)).toBe(false); });
  it("hashes diferentes para mesma senha (salt)", () => { expect(hashPassword("x123456")).not.toBe(hashPassword("x123456")); });
  it("hash malformado retorna false", () => { expect(verifyPassword("x", "sem-formato")).toBe(false); });
  it("hash vazio retorna false", () => { expect(verifyPassword("x", "")).toBe(false); });
});
