/**
 * Next.js instrumentation: start error reporting on the Node.js server and report every
 * unhandled server error (render, route handler, server action) with the route only — no
 * headers, cookies or bodies (scrubbed in src/server/observability/sentry.ts).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { initSentry } = await import("@/server/observability/sentry");
    await initSentry("web");
  }
}

export async function onRequestError(
  err: unknown,
  request: { path: string; method: string },
  context: { routerKind: string; routePath: string; routeType: string },
) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { captureError } = await import("@/server/observability/sentry");
  captureError(err, {
    route: context.routePath,
    routeType: context.routeType,
    method: request.method,
  });
}
