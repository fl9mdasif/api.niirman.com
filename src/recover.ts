import type { RequestHandler } from "express";

/**
 * On the live host a Prisma connection can wedge: queries fail with P1001 or never settle, and a
 * new client in the same process does not help, while a new process always connects. So in
 * production the process exits and the host starts a fresh one for the next request.
 */
export function createRestart(exit: () => void = () => process.exit(1), delayMs = 500) {
  let scheduled = false;
  return (reason: string) => {
    if (scheduled) return;
    scheduled = true;
    console.error(`RESTARTING API: ${reason}`);
    // A short delay lets the 503 reach the caller first.
    setTimeout(exit, delayMs);
  };
}

/** Answers 503 when a request hangs: a stuck query raises no error, so nothing else would notice. */
export function watchdog(onStuck: (reason: string) => void, limitMs = 15_000): RequestHandler {
  return (req, res, next) => {
    const timer = setTimeout(() => {
      onStuck(`${req.method} ${req.path} had no answer after ${limitMs} ms`);
      if (!res.headersSent) res.status(503).json({ ok: false, error: "Database is reconnecting, try again" });
    }, limitMs);
    res.once("close", () => clearTimeout(timer));
    // A route that finishes after the 503 must not throw by answering twice.
    const send = res.send.bind(res);
    res.send = (body) => (res.writableEnded ? res : send(body));
    next();
  };
}
