import { describe, it, expect } from "vitest";
import { TokenBucket, RateLimiter } from "../../src/domain/token-bucket";
describe("token bucket", () => {
  it("permite rajada até a capacidade", () => { const b = new TokenBucket(5, 20/60000, () => 0); for (let i=0;i<5;i++) expect(b.tryConsume()).toBe(true); });
  it("bloqueia após esgotar", () => { const b = new TokenBucket(5, 20/60000, () => 0); for (let i=0;i<5;i++) b.tryConsume(); expect(b.tryConsume()).toBe(false); });
  it("refill libera após tempo", () => { let now=0; const b=new TokenBucket(5,20/60000,()=>now); for(let i=0;i<5;i++) b.tryConsume(); now+=3000; expect(b.tryConsume()).toBe(true); });
  it("não passa da capacidade", () => { let now=0; const b=new TokenBucket(5,20/60000,()=>now); now+=600000; expect(b.available).toBeLessThanOrEqual(5); b.tryConsume(); expect(b.available).toBeLessThanOrEqual(5); });
  it("isolamento por usuário", () => { const r=new RateLimiter(2,20,()=>0); r.tryConsume(1); r.tryConsume(1); expect(r.tryConsume(1)).toBe(false); expect(r.tryConsume(2)).toBe(true); });
  it("custo maior que saldo falha", () => { const b=new TokenBucket(5,20/60000,()=>0); expect(b.tryConsume(6)).toBe(false); });
});
