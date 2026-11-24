/**
 * Shared plumbing for report services: input type, the 5-minute result cache (tag "reports"),
 * name lookups and money helpers. Report results are plain JSON (no Dates) so they cache cleanly.
 */
import "server-only";

import { unstable_cache } from "next/cache";

import { autoGranularity, type DateRange, type Granularity } from "@/lib/reports/range";
import type { ReportResult } from "@/lib/reports/types";
import { db } from "@/server/db";

export type ReportInput = {
  range: DateRange;
  filters: Record<string, string>;
  /** Viewer can see money (labour cost % etc. hidden otherwise) */
  financial: boolean;
  /** Restrict staff-based reports to these staff (team lead scope) */
  staffIds?: string[] | null;
  /** Toronto "today" (tests pin it) */
  today: string;
};

export const REPORTS_TAG = "reports";
export const REPORT_CACHE_SECONDS = 300;
/** Bump when report logic changes, so cached results from the old code aren't served for 5 minutes. */
export const REPORT_CACHE_VERSION = "2";

export const granularityOf = (input: ReportInput): Granularity => {
  const g = input.filters.granularity;
  return g === "day" || g === "week" || g === "month" || g === "quarter"
    ? g
    : autoGranularity(input.range);
};

/** Cache a report for 5 minutes per (report, input). Falls back to a direct run outside Next (worker, tests). */
export function cachedReport(key: string, fn: (input: ReportInput) => Promise<ReportResult>) {
  return async (input: ReportInput): Promise<ReportResult> => {
    const cacheKey = JSON.stringify([
      REPORT_CACHE_VERSION,
      key,
      input.range,
      input.filters,
      input.financial,
      input.staffIds ?? null,
      input.today,
    ]);
    try {
      return await unstable_cache(() => fn(input), ["report", cacheKey], {
        revalidate: REPORT_CACHE_SECONDS,
        tags: [REPORTS_TAG, `${REPORTS_TAG}:${key}`],
      })();
    } catch (err) {
      if (
        /incrementalCache|static generation store|outside a request/i.test(
          String((err as Error)?.message),
        )
      )
        return fn(input);
      throw err;
    }
  };
}

/** Postgres date for a Toronto ymd (Date columns compare as plain dates). */
export const pgDate = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
export const ymdOf = (d: Date | string) =>
  typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);
export const num = (v: unknown) =>
  typeof v === "bigint" ? Number(v) : typeof v === "number" ? v : v == null ? 0 : Number(v);

export async function names(
  kind: "service" | "city" | "team",
  ids: (string | null)[],
): Promise<Map<string, string>> {
  const list = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (!list.length) return new Map();
  const rows =
    kind === "service"
      ? await db.service.findMany({ where: { id: { in: list } }, select: { id: true, name: true } })
      : kind === "city"
        ? await db.city.findMany({ where: { id: { in: list } }, select: { id: true, name: true } })
        : await db.team.findMany({ where: { id: { in: list } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** Staff ids in a team (for the team filter / team-lead scope). */
export async function teamStaffIds(teamId: string): Promise<string[]> {
  return (await db.teamMember.findMany({ where: { teamId }, select: { staffId: true } })).map(
    (m) => m.staffId,
  );
}

/** Fold rows beyond `max` into one "Other" row (summing numeric keys). */
export function foldOther<T extends Record<string, string | number | null>>(
  rows: T[],
  max: number,
  labelKey: keyof T,
  sumKeys: (keyof T)[],
): T[] {
  if (rows.length <= max) return rows;
  const head = rows.slice(0, max - 1);
  const other = { ...rows[0]!, [labelKey]: "Other" } as T;
  for (const k of sumKeys)
    (other as Record<keyof T, unknown>)[k] = rows.slice(max - 1).reduce((s, r) => s + num(r[k]), 0);
  return [...head, other];
}
