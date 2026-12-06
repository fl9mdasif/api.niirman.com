import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Request, Response } from "express";
import { requireAdminSecret } from "./admin-auth";
import { productionProblems } from "./config-guard";
import { orderLeadSchema } from "./schemas";
import { applySecurityHeaders, clientErrorStatus, createWindowCounter, rateLimit, verifyTurnstile } from "./security";

/** A just-enough Response that records what the code under test did to it. */
function fakeResponse() {
  const headers: Record<string, string> = {};
  const result: { status: number; body: unknown } = { status: 200, body: undefined };
  const res = {
    setHeader: (name: string, value: string) => { headers[name] = value; return res; },
    status: (code: number) => { result.status = code; return res; },
    json: (body: unknown) => { result.body = body; return res; },
  };
  return { res: res as unknown as Response, headers, result };
}
const fakeRequest = (props: Partial<Request> & Record<string, unknown>) => props as unknown as Request;

describe("window counter", () => {
  it("allows the budget, then blocks until the window ends", () => {
    let clock = 1_000;
    const counter = createWindowCounter({ windowMs: 60_000, max: 3, now: () => clock });
    assert.deepEqual([1, 2, 3].map(() => counter.consume("a").allowed), [true, true, true]);
    const blocked = counter.consume("a");
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds >= 1 && blocked.retryAfterSeconds <= 60);
    assert.equal(counter.consume("b").allowed, true, "another visitor is unaffected");
    clock += 60_001;
    assert.equal(counter.consume("a").allowed, true, "a new window starts");
  });

  it("isLimited peeks without counting", () => {
    const counter = createWindowCounter({ windowMs: 60_000, max: 2 });
    assert.equal(counter.isLimited("a"), false);
    counter.consume("a");
    assert.equal(counter.isLimited("a"), false);
    counter.consume("a");
    assert.equal(counter.isLimited("a"), true);
    assert.equal(counter.isLimited("a"), true, "asking again changes nothing");
  });

  it("stays within its key cap when flooded with different keys", () => {
    const counter = createWindowCounter({ windowMs: 60_000, max: 5, maxKeys: 100 });
    for (let i = 0; i < 5_000; i += 1) counter.consume(`ip-${i}`);
    assert.ok(counter.size() <= 100, `size was ${counter.size()}`);
  });

  it("rateLimit answers 429 with Retry-After once a visitor is over budget", () => {
    const limit = rateLimit(createWindowCounter({ windowMs: 60_000, max: 1 }));
    let passed = 0;
    const next = () => { passed += 1; };
    limit(fakeRequest({ ip: "9.9.9.9" }), fakeResponse().res, next);
    const second = fakeResponse();
    limit(fakeRequest({ ip: "9.9.9.9" }), second.res, next);
    assert.equal(passed, 1);
    assert.equal(second.result.status, 429);
    assert.ok(second.headers["Retry-After"]);
  });
});

describe("Turnstile verification", () => {
  const reply = (body: unknown, ok = true) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

  it("accepts only a success answer from Cloudflare", async () => {
    assert.equal(await verifyTurnstile("t", "1.1.1.1", "s", reply({ success: true })), true);
    assert.equal(await verifyTurnstile("t", "1.1.1.1", "s", reply({ success: false })), false);
    assert.equal(await verifyTurnstile("t", undefined, "s", reply({ success: "true" })), false);
  });

  it("fails closed on an error status or a network failure", async () => {
    assert.equal(await verifyTurnstile("t", "1.1.1.1", "s", reply({ success: true }, false)), false);
    const down = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    assert.equal(await verifyTurnstile("t", "1.1.1.1", "s", down), false);
  });

  it("sends the secret, the token and the visitor address to Cloudflare", async () => {
    let seen: URLSearchParams | undefined;
    const spy = (async (_url: string, init: { body: URLSearchParams }) => {
      seen = init.body;
      return { ok: true, json: async () => ({ success: true }) };
    }) as unknown as typeof fetch;
    await verifyTurnstile("the-token", "5.6.7.8", "the-secret", spy);
    assert.equal(seen?.get("secret"), "the-secret");
    assert.equal(seen?.get("response"), "the-token");
    assert.equal(seen?.get("remoteip"), "5.6.7.8");
  });
});

describe("client errors from body parsing", () => {
  it("maps bad JSON and oversized bodies to their own 4xx status", () => {
    assert.equal(clientErrorStatus({ status: 400, type: "entity.parse.failed" }), 400);
    assert.equal(clientErrorStatus({ status: 413, type: "entity.too.large" }), 413);
  });

  it("leaves real faults (no 4xx status or type) to the 500 path", () => {
    assert.equal(clientErrorStatus(new Error("boom")), null);
    assert.equal(clientErrorStatus({ status: 500, type: "x" }), null);
    assert.equal(clientErrorStatus({ status: 400 }), null);
  });
});

describe("API security headers", () => {
  it("always sets the basics, and no-store only for /admin", () => {
    const open = fakeResponse();
    applySecurityHeaders(fakeRequest({ path: "/products" }), open.res, () => undefined);
    assert.equal(open.headers["X-Content-Type-Options"], "nosniff");
    assert.match(open.headers["Content-Security-Policy"] ?? "", /frame-ancestors 'none'/);
    assert.equal(open.headers["Cache-Control"], undefined);

    const admin = fakeResponse();
    applySecurityHeaders(fakeRequest({ path: "/admin/sales/orders" }), admin.res, () => undefined);
    assert.equal(admin.headers["Cache-Control"], "no-store");
  });
});

describe("production configuration guard", () => {
  const good = {
    DATABASE_URL: "postgresql://u:p@host/db",
    WEB_ORIGIN: "https://niirman.com",
    ADMIN_API_SECRET: "a".repeat(32),
    TURNSTILE_SECRET_KEY: "x",
  } as NodeJS.ProcessEnv;

  it("passes a complete configuration", () => {
    const { problems, warnings } = productionProblems(good);
    assert.deepEqual(problems, []);
    assert.deepEqual(warnings, []);
  });

  it("refuses a missing database, a localhost or non-https origin and a short admin secret", () => {
    assert.match(productionProblems({ ...good, DATABASE_URL: "" }).problems.join(" "), /DATABASE_URL/);
    assert.match(productionProblems({ ...good, WEB_ORIGIN: "" }).problems.join(" "), /WEB_ORIGIN/);
    assert.match(productionProblems({ ...good, WEB_ORIGIN: "http://localhost:3000" }).problems.join(" "), /WEB_ORIGIN/);
    assert.match(productionProblems({ ...good, WEB_ORIGIN: "http://niirman.com" }).problems.join(" "), /https/);
    assert.match(productionProblems({ ...good, ADMIN_API_SECRET: "short" }).problems.join(" "), /ADMIN_API_SECRET/);
  });

  it("accepts multiple comma-separated https origins, and flags a bad one among them", () => {
    assert.deepEqual(productionProblems({ ...good, WEB_ORIGIN: "https://niirman.com,https://www.niirman.com" }).problems, []);
    assert.match(
      productionProblems({ ...good, WEB_ORIGIN: "https://niirman.com,http://www.niirman.com" }).problems.join(" "),
      /WEB_ORIGIN/,
    );
  });

  it("only warns when Turnstile is not configured", () => {
    const { problems, warnings } = productionProblems({ ...good, TURNSTILE_SECRET_KEY: undefined });
    assert.deepEqual(problems, []);
    assert.match(warnings.join(" "), /TURNSTILE_SECRET_KEY/);
  });
});

describe("admin secret guard", () => {
  it("rejects wrong secrets, accepts the right one, and shuts a guesser out after 20 misses", () => {
    process.env.ADMIN_API_SECRET = "s".repeat(40);
    const guess = (ip: string, secret: string | undefined) => {
      const out = fakeResponse();
      let passed = false;
      requireAdminSecret(fakeRequest({ ip, header: (() => secret) as never }), out.res, () => { passed = true; });
      return { passed, status: out.result.status };
    };

    assert.deepEqual(guess("10.0.0.1", "s".repeat(40)), { passed: true, status: 200 });
    assert.equal(guess("10.0.0.2", "wrong").status, 401);

    for (let i = 0; i < 19; i += 1) guess("10.0.0.3", `wrong-${i}`);
    assert.equal(guess("10.0.0.3", "wrong-20").status, 401, "the 20th miss is still answered normally");
    const locked = guess("10.0.0.3", "s".repeat(40));
    assert.equal(locked.passed, false, "even the right secret is refused while locked out");
    assert.equal(locked.status, 429);
    assert.equal(guess("10.0.0.4", "s".repeat(40)).passed, true, "other addresses are unaffected");
  });
});

describe("lead field limits", () => {
  const base = {
    type: "order", productId: "p1", productName: "Cement", fullName: "Rahim Uddin", phone: "01712345678",
    district: "Chuadanga", address: "Main road, Chuadanga", quantity: 10, unit: "bag", turnstileToken: "t",
  };

  it("accepts a normal order lead", () => {
    assert.equal(orderLeadSchema.safeParse(base).success, true);
  });

  it("rejects oversized names, ids and quantities", () => {
    assert.equal(orderLeadSchema.safeParse({ ...base, productName: "x".repeat(201) }).success, false);
    assert.equal(orderLeadSchema.safeParse({ ...base, productId: "x".repeat(101) }).success, false);
    assert.equal(orderLeadSchema.safeParse({ ...base, quantity: 1e12 }).success, false);
  });
});
