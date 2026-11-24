/**
 * Staff app sync engine (browser only). Every action goes into the IndexedDB queue first, then
 * flush() sends it when online: photos are uploaded straight to storage (presigned PUT), then the
 * ops are posted in order to /api/staff/sync, which applies each once and returns a fresh Today
 * snapshot. Applied ops leave the queue; refused ones stay as "failed" for the cleaner to see.
 */
import { newOpId, type OpKind, type QueuedOp, type StaffToday } from "./apply";
import * as store from "./store";

export type SyncStatus = {
  online: boolean;
  syncing: boolean;
  signedOut: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
};
type Listener = () => void;

const listeners = new Set<Listener>();
let status: SyncStatus = {
  online: true,
  syncing: false,
  signedOut: false,
  lastSyncAt: null,
  lastError: null,
};
let flushing: Promise<void> | null = null;
let again = false;

export const subscribe = (fn: Listener) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const emit = () => listeners.forEach((fn) => fn());
const setStatus = (patch: Partial<SyncStatus>) => {
  status = { ...status, ...patch };
  emit();
};
export const getStatus = () => status;

export async function enqueue(
  kind: OpKind,
  jobId: string,
  payload: Record<string, unknown>,
  blob?: { blob: Blob; type: string },
) {
  const op: QueuedOp = {
    id: newOpId(),
    kind,
    jobId,
    at: new Date().toISOString(),
    payload,
    state: "pending",
  };
  await store.addOp(op, blob);
  emit();
  void flush();
  return op.id;
}

export async function dismiss(op: QueuedOp) {
  await store.removeOp(op);
  emit();
}

/** Put a failed op back in the queue (optionally with changes, e.g. a reason). */
export async function retry(op: QueuedOp, payload?: Record<string, unknown>) {
  await store.removeOp(op);
  await store.addOp({
    ...op,
    seq: undefined,
    payload: { ...op.payload, ...payload },
    state: "pending",
    error: undefined,
  });
  emit();
  void flush();
}

async function uploadPhoto(op: QueuedOp): Promise<"ok" | "offline" | "failed"> {
  const b = await store.getBlob(op.id);
  if (!b) return "failed";
  if (b.uploadedKey) {
    op.payload = { ...op.payload, key: b.uploadedKey };
    return "ok";
  }
  const pre = await fetch("/api/staff/photos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jobId: op.jobId, contentType: b.type }),
  });
  if (pre.status === 401) return "offline";
  const data = (await pre.json().catch(() => null)) as {
    ok?: boolean;
    key?: string;
    url?: string;
    headers?: Record<string, string>;
    error?: string;
  } | null;
  if (!data?.ok || !data.url || !data.key) {
    op.error = data?.error ?? "Couldn't upload the photo.";
    return "failed";
  }
  const put = await fetch(data.url, { method: "PUT", headers: data.headers, body: b.blob });
  if (!put.ok) {
    op.error = `Upload failed (${put.status}).`;
    return put.status >= 500 ? "offline" : "failed";
  }
  await store.setBlobUploaded(op.id, data.key);
  op.payload = { ...op.payload, key: data.key };
  return "ok";
}

async function flushOnce(onSnapshot: (s: StaffToday) => void) {
  const ops = (await store.allOps()).filter((o) => o.state === "pending");
  if (!ops.length) return;
  const batch: QueuedOp[] = [];
  for (const op of ops.slice(0, 40)) {
    if (op.kind === "photo") {
      const r = await uploadPhoto(op);
      if (r === "offline") break; // keep order: later ops wait for this photo
      if (r === "failed") {
        await store.updateOp({ ...op, state: "failed" });
        continue;
      }
    }
    batch.push(op);
  }
  if (!batch.length) return;
  const res = await fetch("/api/staff/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ops: batch.map(({ id, kind, jobId, at, payload }) => ({ id, kind, jobId, at, payload })),
    }),
  });
  if (res.status === 401) {
    setStatus({ signedOut: true });
    return;
  }
  if (!res.ok) throw new Error(`Sync failed (${res.status})`);
  const body = (await res.json()) as {
    results: { id: string; ok: boolean; error?: string; retry?: boolean }[];
    today: StaffToday | null;
  };
  for (const r of body.results) {
    const op = batch.find((o) => o.id === r.id);
    if (!op) continue;
    if (r.ok) await store.removeOp(op);
    else if (!r.retry) await store.updateOp({ ...op, state: "failed", error: r.error });
  }
  if (body.today) {
    await store.writeSnapshot(body.today);
    onSnapshot(body.today);
  }
  setStatus({ signedOut: false, lastSyncAt: new Date().toISOString(), lastError: null });
  if (body.results.length === batch.length && batch.length === 40) again = true;
}

let snapshotSink: (s: StaffToday) => void = () => undefined;
export const onSnapshot = (fn: (s: StaffToday) => void) => {
  snapshotSink = fn;
};

export function flush(): Promise<void> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    setStatus({ online: false });
    return Promise.resolve();
  }
  if (flushing) {
    again = true;
    return flushing;
  }
  setStatus({ syncing: true, online: true });
  flushing = (async () => {
    try {
      do {
        again = false;
        await flushOnce(snapshotSink);
      } while (again);
    } catch (err) {
      const offline = err instanceof TypeError; // fetch network failure
      setStatus({
        lastError: offline ? null : (err as Error).message,
        online: !offline && navigator.onLine,
      });
    } finally {
      flushing = null;
      setStatus({ syncing: false });
      emit();
    }
  })();
  return flushing;
}

/** Pull a fresh snapshot (no pending ops to send). */
export async function refresh(): Promise<StaffToday | null> {
  try {
    const res = await fetch("/api/staff/today", { cache: "no-store" });
    if (res.status === 401) {
      setStatus({ signedOut: true });
      return null;
    }
    if (!res.ok) return null;
    const s = (await res.json()) as StaffToday;
    await store.writeSnapshot(s);
    setStatus({ online: true, lastSyncAt: new Date().toISOString() });
    return s;
  } catch {
    setStatus({ online: false });
    return null;
  }
}

export function setOnline(online: boolean) {
  setStatus({ online });
  if (online) void flush();
}
