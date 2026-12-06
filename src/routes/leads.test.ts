import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";

test("an inquiry is not accepted when no database is configured", async () => {
  const previousUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  const { leads } = await import("./leads");
  const { db, resetDb } = await import("../db");
  // Prisma loads apps/api/.env during import, so clear it once more before rebuilding the client.
  if (db) {
    delete process.env.DATABASE_URL;
    resetDb();
  }

  const app = express();
  app.use(express.json());
  app.use(leads);
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const response = await fetch(`http://127.0.0.1:${address.port}/leads/inquiry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "inquiry",
        fullName: "Test Customer",
        phone: "01712345678",
        subject: "Call request",
        message: "Call me",
        turnstileToken: "test-token",
      }),
    });
    assert.equal(response.status, 503);
    assert.deepEqual((await response.json()).ok, false);
  } finally {
    server.close();
    if (previousUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousUrl;
  }
});
