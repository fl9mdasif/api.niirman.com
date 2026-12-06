import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { createWindowCounter } from "./security";

/**
 * Only apps/web's own trusted server calls these routes (never the browser directly), with a
 * shared secret in a header. There is no per-visitor session here; the visitor-facing login and
 * JWT cookie live in apps/web, which then makes this server-to-server call on their behalf.
 */
export function requireAdminSecret(req: Request, res: Response, next: NextFunction) {
  const expected = process.env.ADMIN_API_SECRET;
  const given = req.header("x-admin-secret");

  if (!expected) {
    res.status(503).json({ ok: false, error: "ADMIN_API_SECRET is not configured" });
    return;
  }
  const caller = req.ip ?? "unknown";
  if (wrongGuesses.isLimited(caller)) {
    res.status(429).json({ ok: false, error: "Too many attempts" });
    return;
  }
  if (!given || !safeEqual(given, expected)) {
    wrongGuesses.consume(caller);
    res.status(401).json({ ok: false, error: "Unauthorized" });
    return;
  }
  next();
}

/** Wrong secrets only: the web server's own correct calls never count. 20 misses per 15 minutes per address. */
const wrongGuesses = createWindowCounter({ windowMs: 15 * 60_000, max: 20 });

/** Constant-time string comparison, so response timing can't leak how much of the secret matched. */
function safeEqual(a: string, b: string) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}
