/**
 * Dunning (pure): reminders at N days overdue (Setting "dunning".reminderDays, default 3/7/14), an
 * optional one-off late fee, and the AR ageing buckets. Missed steps are not replayed: if the
 * worker was down on day 3 and runs on day 8, only the day-7 reminder goes out.
 */
import { pct } from "@/lib/money";

import { addDaysUtc, daysBetween } from "./dates";

export type DunningSettings = {
  reminderDays: number[];
  /** Late fee as basis points of the balance and/or a flat amount, charged once */
  lateFeeBps: number;
  lateFeeCents: number;
  /** Charge the late fee with the reminder sent at this many days overdue (null = never) */
  lateFeeAfterDays: number | null;
  sms: boolean;
  retryCard: boolean;
};

export const DEFAULT_DUNNING: DunningSettings = {
  reminderDays: [3, 7, 14],
  lateFeeBps: 0,
  lateFeeCents: 0,
  lateFeeAfterDays: 14,
  sms: true,
  retryCard: true,
};

export function parseDunning(raw: unknown): DunningSettings {
  const v = (raw ?? {}) as Partial<DunningSettings>;
  const days = Array.isArray(v.reminderDays)
    ? [...new Set(v.reminderDays.map(Number).filter((d) => Number.isInteger(d) && d > 0))].sort(
        (a, b) => a - b,
      )
    : DEFAULT_DUNNING.reminderDays;
  return {
    reminderDays: days.length ? days : DEFAULT_DUNNING.reminderDays,
    lateFeeBps: Math.max(0, Number(v.lateFeeBps) || 0),
    lateFeeCents: Math.max(0, Number(v.lateFeeCents) || 0),
    lateFeeAfterDays:
      v.lateFeeAfterDays === null
        ? null
        : Number.isInteger(v.lateFeeAfterDays)
          ? v.lateFeeAfterDays!
          : (days.at(-1) ?? 14),
    sms: v.sms !== false,
    retryCard: v.retryCard !== false,
  };
}

export const daysOverdue = (dueYmd: string, todayYmd: string) =>
  Math.max(0, daysBetween(dueYmd, todayYmd));

export type DunningInvoice = {
  status: string;
  dueYmd: string;
  reminderCount: number;
  balanceCents: number;
};

/** The reminder due today, if any: step is 1-based (1 = first reminder). */
export function dunningStep(
  inv: DunningInvoice,
  todayYmd: string,
  s: Pick<DunningSettings, "reminderDays">,
) {
  if (!["SENT", "PARTIAL", "OVERDUE"].includes(inv.status) || inv.balanceCents <= 0) return null;
  const od = daysOverdue(inv.dueYmd, todayYmd);
  const reached = s.reminderDays.filter((d) => od >= d).length;
  if (reached <= inv.reminderCount) return null;
  return { step: reached, day: s.reminderDays[reached - 1]!, daysOverdue: od };
}

/** When each reminder is due (09:00 Toronto ≈ 14:00 UTC; the handler re-checks the date anyway). */
export function dunningSchedule(dueYmd: string, s: Pick<DunningSettings, "reminderDays">) {
  return s.reminderDays.map((day, i) => ({
    step: i + 1,
    day,
    ymd: addDaysUtc(dueYmd, day),
    at: new Date(`${addDaysUtc(dueYmd, day)}T14:00:00Z`),
  }));
}

/** Late fee to add with this reminder (0 when none applies or one was already charged). */
export function lateFeeFor(
  step: { day: number },
  balanceCents: number,
  alreadyCharged: boolean,
  s: DunningSettings,
) {
  if (alreadyCharged || s.lateFeeAfterDays === null || step.day < s.lateFeeAfterDays) return 0;
  return s.lateFeeCents + pct(balanceCents, s.lateFeeBps);
}

// ── AR ageing ──────────────────────────────────────────────────────────────────────────────────
export const AGE_BUCKETS = ["current", "d1_30", "d31_60", "d61_90", "d90_plus"] as const;
export type AgeBucket = (typeof AGE_BUCKETS)[number];
export const AGE_LABEL: Record<AgeBucket, string> = {
  current: "Current",
  d1_30: "1–30",
  d31_60: "31–60",
  d61_90: "61–90",
  d90_plus: "90+",
};

export function ageBucket(dueYmd: string, todayYmd: string): AgeBucket {
  const od = daysBetween(dueYmd, todayYmd);
  if (od <= 0) return "current";
  if (od <= 30) return "d1_30";
  if (od <= 60) return "d31_60";
  if (od <= 90) return "d61_90";
  return "d90_plus";
}

export type AgeingInput = {
  clientId: string;
  clientName: string;
  dueYmd: string;
  balanceCents: number;
};
export type AgeingRow = {
  clientId: string;
  clientName: string;
  invoices: number;
  total: number;
} & Record<AgeBucket, number>;

export function ageingReport(rows: AgeingInput[], todayYmd: string) {
  const byClient = new Map<string, AgeingRow>();
  const totals = {
    invoices: 0,
    total: 0,
    current: 0,
    d1_30: 0,
    d31_60: 0,
    d61_90: 0,
    d90_plus: 0,
  } as Omit<AgeingRow, "clientId" | "clientName">;
  for (const r of rows) {
    if (r.balanceCents <= 0) continue;
    const b = ageBucket(r.dueYmd, todayYmd);
    const row = byClient.get(r.clientId) ?? {
      clientId: r.clientId,
      clientName: r.clientName,
      invoices: 0,
      total: 0,
      current: 0,
      d1_30: 0,
      d31_60: 0,
      d61_90: 0,
      d90_plus: 0,
    };
    row.invoices++;
    row.total += r.balanceCents;
    row[b] += r.balanceCents;
    totals.invoices++;
    totals.total += r.balanceCents;
    totals[b] += r.balanceCents;
    byClient.set(r.clientId, row);
  }
  return {
    rows: [...byClient.values()].sort(
      (a, b) => b.total - a.total || a.clientName.localeCompare(b.clientName),
    ),
    totals,
  };
}
