import { describe, it, expect } from "vitest";
import { signToken, verifyToken } from "../../src/domain/jwt";
describe("jwt", () => {
  it("token válido verifica", async () => { const t = await signToken({ sub: "1", username: "ana" }, "secret-123456", "1h"); await expect(verifyToken(t, "secret-123456")).resolves.toMatchObject({ sub: "1", username: "ana" }); });
  it("segredo errado falha", async () => { const t = await signToken({ sub: "1", username: "ana" }, "secret-123456", "1h"); await expect(verifyToken(t, "outro-segredo")).rejects.toThrow(); });
  it("token adulterado falha", async () => { const t = await signToken({ sub: "1", username: "ana" }, "secret-123456", "1h"); await expect(verifyToken(t + "x", "secret-123456")).rejects.toThrow(); });
  it("token expirado falha", async () => { const t = await signToken({ sub: "1", username: "ana" }, "secret-123456", "0s"); await expect(verifyToken(t, "secret-123456")).rejects.toThrow(); });
});
