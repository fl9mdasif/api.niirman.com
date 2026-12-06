/** "Green VIEW Tower!!" -> "green-view-tower". Falls back when nothing usable is left (e.g. a non-Latin name). */
export function slugify(text: string, fallback = "project"): string {
  const slug = text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || fallback;
}

/** Returns `base`, or `base-2`, `base-3`… — the first one `isTaken` says is free. */
export async function uniqueSlug(base: string, isTaken: (slug: string) => Promise<boolean>): Promise<string> {
  let candidate = base;
  for (let n = 2; await isTaken(candidate); n++) candidate = `${base}-${n}`;
  return candidate;
}
