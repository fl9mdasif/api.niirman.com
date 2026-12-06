import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express from "express";
import { createRestart, watchdog } from "./recover";

test("a hung request gets a 503 and asks for a restart; a quick one does not", async () => {
  const reasons: string[] = [];
  const app = express();
  app.use(watchdog((reason) => reasons.push(reason), 50));
  app.get("/ok", (_req, res) => { res.json({ ok: true }); });
  app.get("/hang", (_req, res) => { setTimeout(() => res.json({ late: true }), 100); });
  const server = app.listen(0);
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  assert.equal((await fetch(`${base}/ok`)).status, 200);
  assert.equal((await fetch(`${base}/hang`)).status, 503);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(reasons, ["GET /hang had no answer after 50 ms"]);
  server.close();
});

test("restart exits once however many requests fail", async () => {
  let exits = 0;
  const restart = createRestart(() => { exits++; }, 5);
  restart("first");
  restart("second");
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(exits, 1);
});
