import { appendFile, mkdir, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import express, { type ErrorRequestHandler } from "express";
import { closeDb, db, resetDb } from "./db";
import { describeError, isTransient, sandboxHint } from "./db-resilience";
import { admin } from "./routes/admin";
import { catalog } from "./routes/catalog";
import { leads } from "./routes/leads";
import { sales } from "./routes/sales";
import { calculator } from "./routes/calculator";
import { homepage } from "./routes/homepage";
import { productionProblems } from "./config-guard";
import { createRestart, watchdog } from "./recover";
import { applySecurityHeaders, clientErrorStatus } from "./security";

// In production, refuse to start with a configuration that would fail quietly (no database,
// a guessable admin secret, a wrong browser origin) instead of serving a half-working site.
if (process.env.NODE_ENV === "production") {
  const { problems, warnings } = productionProblems(process.env);
  for (const warning of warnings) console.warn(`CONFIG WARNING: ${warning}`);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`CONFIG ERROR: ${problem}`);
    process.exit(1);
  }
}

const port = Number(process.env.PORT ?? 4000);
const restart = createRestart();
/** A lost database connection: production restarts the process, local dev only rebuilds the client. */
function recoverDb(reason: string) {
  if (process.env.NODE_ENV === "production") restart(reason);
  else resetDb();
}
/** The web app's origin(s), allowed to call this API from the browser. Comma-separated so both
 * the apex and www hostnames work before a www<->apex redirect is set up at the host. */
const webOrigins = (process.env.WEB_ORIGIN ?? "http://localhost:3000").split(",").map((s) => s.trim()).filter(Boolean);

const app = express();
app.disable("x-powered-by");
// Behind Hostinger's reverse proxy every request arrives from the proxy's address; trusting one
// hop makes req.ip the real visitor, which the rate limits depend on. Override with TRUST_PROXY.
const trustProxy = process.env.TRUST_PROXY;
app.set("trust proxy", trustProxy !== undefined ? (Number.isNaN(Number(trustProxy)) ? trustProxy : Number(trustProxy)) : process.env.NODE_ENV === "production" ? 1 : false);
app.use(applySecurityHeaders);
app.use("/admin/calculator", express.json({ limit: "256kb" }));
app.use(express.json({ limit: "20kb" }));

app.use((req, res, next) => {
  res.setHeader("Vary", "Origin");
  if (req.headers.origin && webOrigins.includes(req.headers.origin)) {
    res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
  }
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "GET, POST");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.sendStatus(204);
    return;
  }
  next();
});

// After the body parsers, so a slow upload is not mistaken for a stuck database.
app.use(watchdog(recoverDb));

app.get("/", (_req, res) => {
  res.json({
    name: "Niirman API",
    version: "1.0.0",
    status: "ok",
    endpoints: {
      health: "/health",
      healthDb: "/health/db",
      catalog: "/catalog",
      leads: "/leads",
      sales: "/sales",
      calculator: "/calculator",
    },
  });
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

// Answers "can this process reach the database right now?". Public, so it says only yes or no;
// the reason goes to the log.
app.get("/health/db", async (_req, res) => {
  if (!db) { res.status(503).json({ ok: false }); return; }
  try {
    await db.$queryRaw`SELECT 1`;
    res.json({ ok: true });
  } catch (error) {
    void logFailure("GET", "/health/db", error).catch(() => undefined);
    if (isTransient(error) && !sandboxHint(error)) recoverDb("database unreachable on /health/db");
    res.status(503).json({ ok: false });
  }
});
app.use(catalog);
app.use(leads);
// /admin/* — called only by apps/web's own server (see admin-auth.ts), never the browser.
app.use(admin);
app.use(sales);
app.use(calculator);
app.use(homepage);

app.use((_req, res) => {
  res.status(404).json({ ok: false, error: "Not found" });
});

const errorLog = fileURLToPath(new URL("../logs/api-errors.log", import.meta.url));
/** The file stops growing past this size (the terminal/stdout log keeps going). Set API_ERROR_LOG=off to skip the file. */
const MAX_LOG_BYTES = 1_000_000;

/** One line per failure, on screen and in a file, so the real cause is never lost in a terminal. */
async function logFailure(method: string, path: string, error: unknown) {
  const { name, code, message } = describeError(error);
  const hint = sandboxHint(error);
  const line = `${new Date().toISOString()} ${method} ${path} ${name}${code ? ` ${code}` : ""}: ${message.slice(0, 200)}${hint ? ` | HINT: ${hint}` : ""}`;
  console.error(line);
  if (process.env.API_ERROR_LOG === "off") return;
  await mkdir(fileURLToPath(new URL("../logs/", import.meta.url)), { recursive: true });
  const size = await stat(errorLog).then((info) => info.size).catch(() => 0);
  if (size < MAX_LOG_BYTES) await appendFile(errorLog, `${line}\n`);
}

const onError: ErrorRequestHandler = (error, req, res, _next) => {
  // A visitor's bad request (broken JSON, body too large) is their mistake, not a server fault:
  // answer with its own 4xx status and do not write it to the log.
  const clientStatus = clientErrorStatus(error);
  if (clientStatus !== null) {
    res.status(clientStatus).json({ ok: false, error: clientStatus === 413 ? "Request too large" : "Invalid request" });
    return;
  }
  void logFailure(req.method, req.path, error).catch(() => undefined);
  if (sandboxHint(error)) {
    res.status(503).json({ ok: false, error: "Database is not reachable" });
    return;
  }
  if (isTransient(error)) {
    // The connection is gone; see recover.ts.
    recoverDb(`database unreachable on ${req.method} ${req.path}`);
    res.status(503).setHeader("Retry-After", "1").json({ ok: false, error: "Database is reconnecting, try again" });
    return;
  }
  res.status(500).json({ ok: false, error: "Server error" });
};
app.use(onError);

const server = app.listen(port, () => {
  console.info(`API listening on http://localhost:${port}`);
  // Say now, at startup, whether the database is reachable, instead of letting every page fail later.
  if (!db) return;
  const started = Date.now();
  void db.$queryRaw`SELECT 1`
    .then(() => console.info(`Database connection OK (${Date.now() - started} ms)`))
    .catch((error: unknown) => {
      const { code, message } = describeError(error);
      console.error(`DATABASE UNREACHABLE${code ? ` ${code}` : ""}: ${message}`);
      const hint = sandboxHint(error);
      if (hint) console.error(`HINT: ${hint}`);
    });
});

function shutdown() {
  server.close();
  void closeDb().finally(() => process.exit(0));
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
