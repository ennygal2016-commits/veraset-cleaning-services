/**
 * Staff app service worker (Serwist), registered with scope /staff.
 * - Precaches the build's static assets; caches /_next/static, fonts and images.
 * - Staff pages (HTML) are NetworkFirst with a short timeout and fall back to the cached copy,
 *   so today's screens open offline. The Today page warms the cache for each of its job pages.
 * - /api/staff/today is NetworkFirst (the app also keeps its own IndexedDB snapshot).
 * - Mutations are never cached: the app queues them in IndexedDB and syncs when online.
 * - Web Push: shows the notification and focuses/opens the app at the payload URL.
 */
import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { ExpirationPlugin, NetworkFirst, NetworkOnly, Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}
declare const self: ServiceWorkerGlobalScope;

const isStaffPage = (url: URL, request: Request) =>
  url.origin === self.location.origin &&
  url.pathname.startsWith("/staff") &&
  request.method === "GET" &&
  !request.headers.has("RSC") &&
  (request.mode === "navigate" || (request.headers.get("Accept") ?? "").includes("text/html"));

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: false,
  runtimeCaching: [
    {
      matcher: ({ url }) =>
        url.pathname.startsWith("/api/staff/") && url.pathname !== "/api/staff/today",
      handler: new NetworkOnly(),
    },
    {
      matcher: ({ url }) => url.pathname === "/api/staff/today",
      handler: new NetworkFirst({
        cacheName: "staff-api",
        networkTimeoutSeconds: 5,
        plugins: [new ExpirationPlugin({ maxEntries: 4, maxAgeSeconds: 2 * 86_400 })],
      }),
    },
    {
      matcher: ({ url, request }) => isStaffPage(url, request),
      handler: new NetworkFirst({
        cacheName: "staff-pages",
        networkTimeoutSeconds: 4,
        matchOptions: { ignoreVary: true },
        plugins: [new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 2 * 86_400 })],
      }),
    },
    ...defaultCache,
  ],
});

serwist.addEventListeners();

self.addEventListener("push", (event) => {
  let data: { title?: string; body?: string; url?: string; tag?: string } = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    data = { body: event.data?.text() };
  }
  event.waitUntil(
    self.registration.showNotification(data.title ?? "Brightnest", {
      body: data.body ?? "",
      icon: "/icons/staff/192",
      badge: "/icons/staff/96",
      tag: data.tag,
      data: { url: data.url ?? "/staff" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(
    (event.notification.data as { url?: string })?.url ?? "/staff",
    self.location.origin,
  ).href;
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const existing = all.find((c) => new URL(c.url).pathname.startsWith("/staff"));
      if (existing) {
        await existing.focus();
        return existing.navigate(target);
      }
      return self.clients.openWindow(target);
    })(),
  );
});

/** The app asks the worker to warm the page cache for today's job screens. */
self.addEventListener("message", (event) => {
  const msg = event.data as { type?: string; urls?: string[] } | null;
  if (msg?.type !== "warm" || !Array.isArray(msg.urls)) return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open("staff-pages");
      for (const u of msg.urls!.slice(0, 20)) {
        const url = new URL(u, self.location.origin);
        if (url.origin !== self.location.origin || !url.pathname.startsWith("/staff")) continue;
        try {
          const res = await fetch(url, {
            credentials: "include",
            headers: { Accept: "text/html" },
          });
          if (res.ok && !res.redirected) await cache.put(url, res);
        } catch {
          /* offline: keep what we have */
        }
      }
    })(),
  );
});
