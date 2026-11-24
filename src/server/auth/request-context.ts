import { headers } from "next/headers";

/** Client IP and user agent for audit entries and rate limits. */
export async function requestContext() {
  const h = await headers();
  return fromHeaders(h);
}

export function fromHeaders(h: { get(name: string): string | null }) {
  // First hop of X-Forwarded-For is the client when behind our own proxy/load balancer.
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || h.get("x-real-ip") || "unknown";
  return { ip, userAgent: h.get("user-agent") };
}
