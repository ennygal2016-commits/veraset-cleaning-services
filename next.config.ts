import withSerwistInit from "@serwist/next";
import type { NextConfig } from "next";

import { buildCsp, staticSecurityHeaders } from "./src/lib/security/headers";

/**
 * Staff app service worker (src/app/sw.ts → public/sw.js). Registered by the staff app itself
 * with scope /staff. Off in `next dev` unless NEXT_PUBLIC_SERWIST_DEV=1 (stale caches make dev confusing);
 * verify offline/installation with `pnpm build && pnpm start` or NEXT_PUBLIC_SERWIST_DEV=1 pnpm dev.
 */
const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  register: false,
  reloadOnOnline: false,
  cacheOnNavigation: false,
  disable: process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_SERWIST_DEV !== "1",
});

const nextConfig: NextConfig = {
  // Native module / Node-only renderer — load from node_modules at runtime instead of bundling.
  serverExternalPackages: [
    "@node-rs/argon2",
    "@react-pdf/renderer",
    "@sentry/node",
    // BullMQ has optional drivers (@valkey/valkey-glide) webpack can't resolve; load it from node_modules.
    "bullmq",
  ],
  experimental: {
    // forbidden() / unauthorized() → app/forbidden.tsx with HTTP 403 / 401.
    authInterrupts: true,
    // Quote form (5 photos × 5 MB) and careers résumé uploads go through server actions.
    serverActions: { bodySizeLimit: "30mb" },
    // Tree-shake barrel packages so one import doesn't pull a whole library into a page.
    optimizePackageImports: ["radix-ui", "lucide-react", "date-fns"],
  },
  poweredByHeader: false,
  // CMS images (/media/{id}) go through the optimiser: AVIF first, then WebP; long cache.
  images: { formats: ["image/avif", "image/webp"], minimumCacheTTL: 31_536_000 },
  /**
   * Permanent redirects for common legacy URL patterns (previous site / old links). Site-specific
   * old URLs are managed in Admin → Marketing → Redirects (database, no redeploy).
   */
  async redirects() {
    const r = (source: string, destination: string) => ({ source, destination, permanent: true });
    return [
      r("/home", "/"),
      r("/index.html", "/"),
      r("/services", "/cleaning-services"),
      r("/services/:slug", "/cleaning-services/:slug"),
      r("/cleaning", "/cleaning-services"),
      r("/areas", "/service-areas"),
      r("/areas/:city", "/service-areas/:city"),
      r("/locations", "/service-areas"),
      r("/locations/:city", "/service-areas/:city"),
      r("/blog", "/cleaning-resources"),
      r("/blog/:slug", "/cleaning-resources/:slug"),
      r("/book-now", "/book"),
      r("/booking", "/book"),
      r("/contact-us", "/contact"),
      r("/get-a-quote", "/contact"),
      r("/quote", "/contact"),
      r("/faqs", "/faq"),
      r("/about-us", "/about"),
      r("/privacy-policy", "/privacy"),
      r("/terms-of-service", "/terms"),
      r("/terms-and-conditions", "/terms"),
      r("/jobs", "/careers"),
    ];
  },
  // Security headers on every response; page CSPs are set per request in src/middleware.ts.
  async headers() {
    const prod = process.env.NODE_ENV === "production";
    return [
      { source: "/:path*", headers: staticSecurityHeaders(prod) },
      {
        source: "/api/:path*",
        headers: [{ key: "Content-Security-Policy", value: buildCsp("api") }],
      },
    ];
  },
};

export default withSerwist(nextConfig);
