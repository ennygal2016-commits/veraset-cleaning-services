/**
 * 301 redirect rules (pure). Paths are normalised (lower case, no trailing slash, no query) so
 * "/Old-Page/" and "/old-page" are one rule. App areas and assets can never be redirected, and a
 * rule may not create a loop or a chain (A → B when B already redirects): chains cost crawl budget.
 */
const PROTECTED = /^\/(admin|account|staff|api|login|_next|media|pay|unsubscribe)(\/|$)/;

export function normalizePath(raw: string): string | null {
  let p = raw.trim();
  if (!p) return null;
  try {
    if (/^https?:\/\//i.test(p)) p = new URL(p).pathname;
  } catch {
    return null;
  }
  p = p.split(/[?#]/)[0]!;
  if (!p.startsWith("/")) p = `/${p}`;
  p = p.replace(/\/{2,}/g, "/");
  if (p.length > 1) p = p.replace(/\/+$/, "");
  try {
    p = decodeURI(p);
  } catch {
    return null;
  }
  if (!/^\/[\w\-./~%]*$/.test(p) || p.includes("..")) return null;
  return p.toLowerCase();
}

/** Destination: a site path (normalised, query allowed) or an https URL. */
export function normalizeTarget(raw: string): string | null {
  const t = raw.trim();
  if (/^https:\/\/[^\s]+$/i.test(t)) {
    try {
      return new URL(t).toString();
    } catch {
      return null;
    }
  }
  if (!t.startsWith("/") || t.startsWith("//")) return null;
  const [path, rest] = [t.split(/[?#]/)[0]!, t.slice(t.split(/[?#]/)[0]!.length)];
  const p = normalizePath(path);
  return p ? p + rest : null;
}

export type RedirectRule = { id?: string; fromPath: string; toPath: string };

export type RedirectCheck =
  { ok: true; fromPath: string; toPath: string } | { ok: false; error: string };

export function checkRedirect(
  input: { from: string; to: string; id?: string },
  existing: RedirectRule[],
): RedirectCheck {
  const fromPath = normalizePath(input.from);
  if (!fromPath || fromPath === "/")
    return { ok: false, error: "Enter the old path, e.g. /old-page." };
  if (PROTECTED.test(fromPath))
    return { ok: false, error: "App, API and asset paths can't be redirected." };
  const toPath = normalizeTarget(input.to);
  if (!toPath) return { ok: false, error: "Enter a path starting with / or an https:// address." };
  const targetPath = toPath.startsWith("/") ? normalizePath(toPath) : null;
  if (targetPath === fromPath) return { ok: false, error: "A page can't redirect to itself." };
  const others = existing.filter((r) => r.id !== input.id);
  if (others.some((r) => r.fromPath === fromPath))
    return { ok: false, error: `${fromPath} already redirects somewhere.` };
  if (targetPath && others.some((r) => r.fromPath === targetPath))
    return {
      ok: false,
      error: `${targetPath} is itself redirected — point straight at its destination.`,
    };
  if (others.some((r) => r.toPath.startsWith("/") && normalizePath(r.toPath) === fromPath))
    return {
      ok: false,
      error: `Other redirects point at ${fromPath}. Update them first so they don't chain.`,
    };
  return { ok: true, fromPath, toPath };
}

/** Middleware lookup (map from normalised path). */
export function matchRedirect(
  pathname: string,
  rules: Map<string, { toPath: string; permanent: boolean }>,
) {
  const p = normalizePath(pathname);
  return p ? (rules.get(p) ?? null) : null;
}
