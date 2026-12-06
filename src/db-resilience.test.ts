import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma } from "@prisma/client";
import { describeError, isTransient, sandboxHint, throttled, withPoolParams } from "./db-resilience";

const known = (code: string) => new Prisma.PrismaClientKnownRequestError("boom", { code, clientVersion: "6.19.3" });

describe("isTransient", () => {
  it("treats connection-level Prisma errors as transient", () => {
    for (const code of ["P1001", "P1002", "P1008", "P1017", "P2024", "P2037"]) assert.equal(isTransient(known(code)), true, code);
    assert.equal(isTransient(new Prisma.PrismaClientInitializationError("can't reach", "6.19.3", "P1001")), true);
  });

  it("does not retry mistakes in the query or the data", () => {
    for (const code of ["P2002", "P2025", "P2003"]) assert.equal(isTransient(known(code)), false, code);
    assert.equal(isTransient(new Error("plain")), false);
  });

  it("recognises a dropped connection reported without a code", () => {
    assert.equal(isTransient(new Prisma.PrismaClientUnknownRequestError("Error in PostgreSQL connection: Closed", { clientVersion: "6.19.3" })), true);
  });
});

describe("withPoolParams", () => {
  const url = "postgresql://user:p%40ss@host-pooler.neon.tech/neondb?channel_binding=require&sslmode=require";

  it("keeps the original URL and adds pool settings", () => {
    const result = withPoolParams(url);
    assert.ok(result.startsWith("postgresql://user:p%40ss@host-pooler.neon.tech/neondb?"));
    const params = new URL(result).searchParams;
    assert.equal(params.get("sslmode"), "require");
    assert.equal(params.get("channel_binding"), "require");
    assert.equal(params.get("connection_limit"), "5");
    assert.equal(params.get("max_idle_connection_lifetime"), "60");
    assert.equal(params.get("connect_timeout"), "15");
  });

  it("never overrides what the URL already sets", () => {
    assert.equal(new URL(withPoolParams(`${url}&connection_limit=12`)).searchParams.get("connection_limit"), "12");
  });

  it("works on a URL with no query string", () => {
    assert.equal(new URL(withPoolParams("postgresql://u:p@h/db")).searchParams.get("pool_timeout"), "20");
  });
});

describe("describeError", () => {
  it("keeps the code and strips connection strings from the message", () => {
    const info = describeError(known("P1001"));
    assert.equal(info.code, "P1001");
    const leaky = describeError(new Error("failed to connect to postgresql://user:secret@host/db?sslmode=require now"));
    assert.ok(!leaky.message.includes("secret"));
    assert.ok(leaky.message.includes("<url>"));
  });
});

describe("sandboxHint", () => {
  it("explains the Windows TLS credential failure", () => {
    const error = new Prisma.PrismaClientInitializationError(
      "Error opening a TLS connection: No credentials are available in the security package (os error -2146893042)", "6.19.3", "P1001");
    assert.match(sandboxHint(error) ?? "", /normal terminal/);
  });

  it("stays quiet for ordinary errors", () => {
    assert.equal(sandboxHint(known("P1017")), undefined);
    assert.equal(sandboxHint(new Error("boom")), undefined);
  });
});

describe("throttled", () => {
  it("runs the reset once per window", () => {
    let calls = 0;
    let clock = 10_000;
    const reset = throttled(() => { calls += 1; }, 2000, () => clock);
    assert.equal(reset(), true);
    assert.equal(reset(), false);
    clock += 1999;
    assert.equal(reset(), false);
    clock += 2;
    assert.equal(reset(), true);
    assert.equal(calls, 2);
  });
});
