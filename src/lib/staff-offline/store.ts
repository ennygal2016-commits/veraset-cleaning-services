/**
 * IndexedDB for the staff app (browser only): the op queue (ordered by seq), photo blobs keyed by
 * op id, and key/value (Today snapshot, owner). One device can be shared: when a different user
 * signs in, everything is cleared.
 */
import { openDB, type DBSchema, type IDBPDatabase } from "idb";

import type { QueuedOp, StaffToday } from "./apply";

interface StaffDB extends DBSchema {
  ops: { key: number; value: QueuedOp & { seq?: number }; indexes: { byId: string } };
  blobs: { key: string; value: { blob: Blob; type: string; uploadedKey?: string } };
  kv: { key: string; value: unknown };
}

let dbp: Promise<IDBPDatabase<StaffDB>> | null = null;
function db() {
  dbp ??= openDB<StaffDB>("brightnest-staff", 1, {
    upgrade(d) {
      d.createObjectStore("ops", { keyPath: "seq", autoIncrement: true }).createIndex(
        "byId",
        "id",
        { unique: true },
      );
      d.createObjectStore("blobs");
      d.createObjectStore("kv");
    },
  });
  return dbp;
}

export async function claimDevice(userId: string) {
  const d = await db();
  const owner = await d.get("kv", "owner");
  if (owner && owner !== userId) {
    const tx = d.transaction(["ops", "blobs", "kv"], "readwrite");
    await Promise.all([
      tx.objectStore("ops").clear(),
      tx.objectStore("blobs").clear(),
      tx.objectStore("kv").clear(),
    ]);
    await tx.done;
  }
  if (owner !== userId) await d.put("kv", userId, "owner");
}

export async function allOps(): Promise<QueuedOp[]> {
  return (await db()).getAll("ops");
}

export async function addOp(op: QueuedOp, blob?: { blob: Blob; type: string }) {
  const d = await db();
  const tx = d.transaction(["ops", "blobs"], "readwrite");
  if (blob) await tx.objectStore("blobs").put(blob, op.id);
  await tx.objectStore("ops").add(op);
  await tx.done;
}

export async function updateOp(op: QueuedOp) {
  if (op.seq != null) await (await db()).put("ops", op);
}

export async function removeOp(op: QueuedOp) {
  const d = await db();
  const tx = d.transaction(["ops", "blobs"], "readwrite");
  if (op.seq != null) await tx.objectStore("ops").delete(op.seq);
  await tx.objectStore("blobs").delete(op.id);
  await tx.done;
}

export async function getBlob(opId: string) {
  return (await db()).get("blobs", opId);
}

export async function setBlobUploaded(opId: string, key: string) {
  const d = await db();
  const b = await d.get("blobs", opId);
  if (b) await d.put("blobs", { ...b, uploadedKey: key }, opId);
}

export async function readSnapshot(): Promise<StaffToday | null> {
  return ((await (await db()).get("kv", "today")) as StaffToday | undefined) ?? null;
}

export async function writeSnapshot(s: StaffToday) {
  await (await db()).put("kv", s, "today");
}
