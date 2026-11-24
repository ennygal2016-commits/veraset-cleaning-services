"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { overlay, type QueuedOp, type StaffToday } from "@/lib/staff-offline/apply";
import * as engine from "@/lib/staff-offline/engine";
import * as store from "@/lib/staff-offline/store";

type Ctx = {
  /** Last server snapshot with pending ops applied (null until loaded). */
  today: StaffToday | null;
  ops: QueuedOp[];
  status: engine.SyncStatus;
  enqueue: typeof engine.enqueue;
  retry: typeof engine.retry;
  dismiss: typeof engine.dismiss;
  syncNow: () => void;
  /** Pull a fresh snapshot (after online-only actions such as reassigning a task). */
  refresh: () => void;
  /** Pages rendered online hand their server snapshot over (newer one wins). */
  seed: (s: StaffToday) => void;
};

const StaffAppContext = createContext<Ctx | null>(null);

export function useStaffApp() {
  const ctx = useContext(StaffAppContext);
  if (!ctx) throw new Error("useStaffApp must be used inside StaffAppProvider");
  return ctx;
}

const newer = (a: StaffToday | null, b: StaffToday) =>
  !a || a.today !== b.today || a.generatedAt <= b.generatedAt;

/** Registers the service worker (scope /staff), owns the offline queue and keeps it flowing. */
export function StaffAppProvider({
  userId,
  children,
}: {
  userId: string;
  children: React.ReactNode;
}) {
  const [snapshot, setSnapshot] = useState<StaffToday | null>(null);
  const [ops, setOps] = useState<QueuedOp[]>([]);
  const status = useSyncExternalStore(engine.subscribe, engine.getStatus, engine.getStatus);
  const ready = useRef<Promise<void> | null>(null);
  const pendingSeed = useRef<StaffToday | null>(null);

  const accept = useCallback((s: StaffToday) => {
    setSnapshot((cur) => (newer(cur, s) ? s : cur));
  }, []);

  useEffect(() => {
    ready.current = (async () => {
      await store.claimDevice(userId);
      const saved = await store.readSnapshot();
      const seeded = pendingSeed.current;
      const best = saved && seeded ? (newer(saved, seeded) ? seeded : saved) : (seeded ?? saved);
      if (best) {
        setSnapshot(best);
        await store.writeSnapshot(best);
      }
      setOps(await store.allOps());
    })();
    engine.onSnapshot(accept);
    const unsub = engine.subscribe(() => void store.allOps().then(setOps));
    const on = () => engine.setOnline(true);
    const off = () => engine.setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    engine.setOnline(navigator.onLine);
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") void engine.flush();
    }, 30_000);
    const vis = () => document.visibilityState === "visible" && void engine.flush();
    document.addEventListener("visibilitychange", vis);
    // The worker is only built for production (or NEXT_PUBLIC_SERWIST_DEV=1 pnpm dev).
    if (
      "serviceWorker" in navigator &&
      (process.env.NODE_ENV === "production" || process.env.NEXT_PUBLIC_SERWIST_DEV === "1")
    ) {
      navigator.serviceWorker.register("/sw.js", { scope: "/staff" }).catch(() => undefined);
    }
    return () => {
      unsub();
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [userId, accept]);

  const seed = useCallback(
    (s: StaffToday) => {
      pendingSeed.current = s;
      if (!ready.current) return;
      void ready.current.then(async () => {
        accept(s);
        const saved = await store.readSnapshot();
        if (!saved || newer(saved, s)) await store.writeSnapshot(s);
      });
    },
    [accept],
  );

  const today = useMemo(() => (snapshot ? overlay(snapshot, ops) : null), [snapshot, ops]);
  const value = useMemo<Ctx>(
    () => ({
      today,
      ops,
      status,
      enqueue: engine.enqueue,
      retry: engine.retry,
      dismiss: engine.dismiss,
      syncNow: () => void engine.flush(),
      refresh: () => void engine.refresh().then((s) => s && accept(s)),
      seed,
    }),
    [today, ops, status, seed, accept],
  );
  return <StaffAppContext.Provider value={value}>{children}</StaffAppContext.Provider>;
}

/** Drop-in for server pages: hands the freshly rendered snapshot to the provider. */
export function SeedSnapshot({ data }: { data: StaffToday }) {
  const { seed } = useStaffApp();
  useEffect(() => seed(data), [seed, data]);
  return null;
}

/** Ask the service worker to cache these staff pages for offline use. */
export function useWarmPages(urls: string[]) {
  const key = urls.join("|");
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !key) return;
    void navigator.serviceWorker.ready.then((reg) =>
      reg.active?.postMessage({ type: "warm", urls: key.split("|") }),
    );
  }, [key]);
}
