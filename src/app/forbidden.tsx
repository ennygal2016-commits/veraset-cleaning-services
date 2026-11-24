import { AccessDenied } from "@/components/auth/access-denied";

/**
 * Rendered with HTTP 403 whenever forbidden() is called (requirePermission).
 * Must stay static: boundary fallbacks are serialised into every route's RSC tree, so reading
 * cookies here would make every page in the app dynamic (no static generation / ISR).
 * /login/continue sends a signed-in user to their own home area.
 */
export default function Forbidden() {
  return <AccessDenied homeHref="/login/continue" />;
}
