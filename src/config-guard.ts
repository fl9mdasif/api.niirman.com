/**
 * What a production deploy must have before the API is allowed to start. Anything wrong here would
 * otherwise fail quietly: leads accepted but never stored, an admin secret anyone could guess, or
 * a browser origin that does not match the real site.
 */
export function productionProblems(env: NodeJS.ProcessEnv) {
  const problems: string[] = [];
  const warnings: string[] = [];

  if (!env.DATABASE_URL) {
    problems.push("DATABASE_URL is not set: the API would serve placeholder data and drop every lead.");
  }

  const originsRaw = env.WEB_ORIGIN?.trim();
  if (!originsRaw) {
    problems.push("WEB_ORIGIN is not set: set it to the site's public https:// address (comma-separate more than one).");
  } else {
    const origins = originsRaw.split(",").map((s) => s.trim()).filter(Boolean);
    const bad = origins.filter((origin) => !origin.startsWith("https://") || /localhost|127\.0\.0\.1/.test(origin));
    if (bad.length > 0) {
      problems.push(`WEB_ORIGIN must be the public https:// address of the site (got "${bad.join(", ")}").`);
    }
  }

  if ((env.ADMIN_API_SECRET ?? "").length < 32) {
    problems.push("ADMIN_API_SECRET must be at least 32 characters (use `openssl rand -hex 32`).");
  }

  if (!env.TURNSTILE_SECRET_KEY) {
    warnings.push("TURNSTILE_SECRET_KEY is not set: the Buy Now and Contact forms have no bot check (rate limit only).");
  }

  return { problems, warnings };
}
