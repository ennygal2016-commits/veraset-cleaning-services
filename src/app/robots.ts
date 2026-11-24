import type { MetadataRoute } from "next";

import { absoluteUrl } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Private areas and utility routes (also noindex via metadata / auth).
        disallow: [
          "/admin",
          "/account",
          "/staff",
          "/api/",
          "/dev",
          "/login",
          "/forgot-password",
          "/reset-password",
          "/book",
          "/access-denied",
          // Capability links (the token is the credential) must never be crawled or cached.
          "/pay/",
          "/unsubscribe/",
        ],
      },
    ],
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
