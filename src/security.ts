import type { NextFunction, Request, Response } from "express";

/**
 * A fixed-window counter per key. The map is capped, so a flood of different keys cannot grow
 * memory without limit: when it is full, expired entries go first, then the oldest ones.
 */
export function createWindowCounter({
  windowMs, max, maxKeys = 10_000, now = Date.now,
}: { windowMs: number; max: number; maxKeys?: number; now?: () => number }) {
  const hits = new Map<string, { count: number; reset: number }>();

  function makeRoom(time: number) {
    if (hits.size < maxKeys) return;
    for (const [key, entry] of hits) if (entry.reset <= time) hits.delete(key);
    while (hits.size >= maxKeys) {
      const oldest = hits.keys().next();
      if (oldest.done) break;
      hits.delete(oldest.value);
    }
  }

  return {
    /** Counts one more attempt for `key`. `allowed` is false once the window's budget is spent. */
    consume(key: string) {
      const time = now();
      let entry = hits.get(key);
      if (!entry || entry.reset <= time) {
        makeRoom(time);
        entry = { count: 0, reset: time + windowMs };
        hits.set(key, entry);
      }
      entry.count += 1;
      return { allowed: entry.count <= max, retryAfterSeconds: Math.max(1, Math.ceil((entry.reset - time) / 1000)) };
    },
    /** True when `key` has already spent its budget in the current window (does not count). */
    isLimited(key: string) {
      const entry = hits.get(key);
      return !!entry && entry.reset > now() && entry.count >= max;
    },
    size: () => hits.size,
  };
}

/** Express middleware that answers 429 when a client (by req.ip) is over the counter's budget. */
export function rateLimit(counter: ReturnType<typeof createWindowCounter>) {
  return (req: Request, res: Response, next: NextFunction) => {
    const { allowed, retryAfterSeconds } = counter.consume(req.ip ?? "unknown");
    if (allowed) return next();
    res.setHeader("Retry-After", String(retryAfterSeconds));
    res.status(429).json({ ok: false, error: "Too many requests. Please try again in a little while." });
  };
}

/** Asks Cloudflare whether a Turnstile token is real. Any failure (network, timeout) counts as "no". */
export async function verifyTurnstile(
  token: string,
  remoteIp: string | undefined,
  secret: string,
  fetchImpl: typeof fetch = fetch,
) {
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (remoteIp) body.set("remoteip", remoteIp);
    const response = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return false;
    const result = (await response.json()) as { success?: unknown };
    return result.success === true;
  } catch {
    return false;
  }
}

/** Plain HTTP errors from body parsing (bad JSON, body too large) carry a 4xx status and a type. */
export function clientErrorStatus(error: unknown) {
  const status = (error as { status?: unknown })?.status;
  const type = (error as { type?: unknown })?.type;
  return typeof status === "number" && status >= 400 && status < 500 && typeof type === "string" ? status : null;
}

/** Headers for an API that only ever answers JSON. */
export function applySecurityHeaders(req: Request, res: Response, next: NextFunction) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  if (req.path.startsWith("/admin")) res.setHeader("Cache-Control", "no-store");
  next();
}
