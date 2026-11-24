import type { Metadata } from "next";

import { AccessDenied } from "@/components/auth/access-denied";
import { homeFor } from "@/server/auth/can";
import { getCurrentUser } from "@/server/auth/current-user";

export const metadata: Metadata = { title: "Access denied", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Target of the middleware's 403 rewrite (status is set by the middleware). */
export default async function AccessDeniedPage() {
  const user = await getCurrentUser();
  const home = user ? homeFor(user) : null;
  return <AccessDenied homeHref={home === "/access-denied" ? null : home} />;
}
