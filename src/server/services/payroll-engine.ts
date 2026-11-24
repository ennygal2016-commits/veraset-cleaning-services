/**
 * Payroll calculation (pure; integer cents; fully unit-tested). One staff member, one pay period.
 *
 * Ontario ESA rules applied to EMPLOYEES (contractors get their pay rule only):
 * - Overtime: hours over 44 in a work week (Sunday–Saturday) at 1.5× the regular rate. Hours worked
 *   on a public holiday that are paid at premium don't count toward the 44 (ESA s. 22(10)).
 * - Public holiday pay: for each statutory holiday in the period, (regular wages + vacation pay
 *   earned in the 4 work weeks before the holiday's week) ÷ 20. The loader supplies that base.
 * - Working on a public holiday: premium 1.5× for those hours, in addition to public holiday pay.
 * - Piece-rate (per job, % of job) employees: overtime premium = 0.5 × effective hourly rate
 *   (that week's job earnings ÷ hours) × overtime hours.
 * Travel time counts as work when the rule pays travel. Mileage and reimbursements are non-taxable;
 * tips pass straight through.
 */
export type PayRuleInput = {
  type: "HOURLY" | "PER_JOB" | "PERCENT_OF_JOB";
  hourlyRateCents?: number | null;
  perJobCents?: number | null;
  percentBps?: number | null;
  overtimeAfterMinutes: number;
  overtimeMultiplierBps: number;
  paidTravel: boolean;
  mileageRateCents: number;
};

export type WorkEntry = {
  id: string;
  /** Toronto calendar day of the clock-in ("yyyy-MM-dd") */
  ymd: string;
  start: Date;
  end: Date;
  breakMinutes: number;
  travelMinutes: number;
  mileageKm: number;
  tipsCents: number;
  jobId?: string | null;
  /** Pre-tax job value and crew size, for percentage rules */
  jobPreTaxCents?: number | null;
  teamSize?: number | null;
};

export type Adjustment = {
  kind: "BONUS" | "REIMBURSEMENT" | "DEDUCTION";
  amountCents: number;
  note: string;
};

export type PayInput = {
  employmentType: "EMPLOYEE" | "CONTRACTOR";
  rule: PayRuleInput;
  entries: WorkEntry[];
  /** Statutory holidays in the period with their 4-week wage base (regular wages + vacation pay). */
  holidays: { ymd: string; name: string; baseCents: number }[];
  adjustments?: Adjustment[];
};

export type PayLine = {
  code:
    | "REG"
    | "OT"
    | "OT_PREMIUM"
    | "STAT"
    | "STAT_PREMIUM"
    | "TRAVEL"
    | "PER_JOB"
    | "PERCENT"
    | "BONUS"
    | "MILEAGE"
    | "REIMBURSEMENT"
    | "TIPS"
    | "DEDUCTION";
  label: string;
  minutes?: number;
  rateCents?: number;
  amountCents: number;
  taxable: boolean;
};

export type PayResult = {
  lines: PayLine[];
  workedMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  holidayWorkedMinutes: number;
  travelMinutes: number;
  grossCents: number;
  nonTaxableCents: number;
  deductionsCents: number;
  totalCents: number;
  weeks: { weekStart: string; minutes: number; overtimeMinutes: number }[];
};

/** rate (cents/hour) × minutes, rounded half-up with integer maths. */
export const minutesPay = (rateCents: number, minutes: number) =>
  Math.floor((rateCents * minutes + 30) / 60);
const bps = (amount: number, b: number) => Math.floor((amount * b + 5000) / 10000);

const ymdDay = (ymd: string) => new Date(`${ymd}T12:00:00Z`).getUTCDay();
const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** Sunday that starts the ESA work week containing `ymd`. */
export const weekStartOf = (ymd: string) => addDays(ymd, -ymdDay(ymd));

export function workedMinutes(e: Pick<WorkEntry, "start" | "end" | "breakMinutes">) {
  return Math.max(
    0,
    Math.round((e.end.getTime() - e.start.getTime()) / 60_000) - Math.max(0, e.breakMinutes),
  );
}

export function calculatePay(input: PayInput): PayResult {
  const { rule, entries } = input;
  const employee = input.employmentType === "EMPLOYEE";
  const holidaySet = new Set(input.holidays.map((h) => h.ymd));
  const rate = rule.hourlyRateCents ?? 0;
  const otMultiplier = rule.overtimeMultiplierBps ?? 15000;
  const lines: PayLine[] = [];

  // Minutes per entry: on-site + paid travel (travel counts as work only when paid).
  const rows = entries.map((e) => {
    const onSite = workedMinutes(e);
    const travel = rule.paidTravel ? Math.max(0, e.travelMinutes) : 0;
    return { e, onSite, travel, onHoliday: employee && holidaySet.has(e.ymd) };
  });
  const travelMinutes = rows.reduce((s, r) => s + r.travel, 0);

  // Job earnings for piece-rate rules (one payment per job, even with several entries).
  const jobPay = new Map<string, { cents: number; ymd: string }>();
  if (rule.type !== "HOURLY") {
    for (const r of rows) {
      const id = r.e.jobId;
      if (!id || jobPay.has(id)) continue;
      const cents =
        rule.type === "PER_JOB"
          ? (rule.perJobCents ?? 0)
          : bps(
              Math.floor((r.e.jobPreTaxCents ?? 0) / Math.max(1, r.e.teamSize ?? 1)),
              rule.percentBps ?? 0,
            );
      jobPay.set(id, { cents, ymd: r.e.ymd });
    }
  }

  // Weekly overtime (employees only). Holiday hours paid at premium are excluded from the count.
  const weeks = new Map<string, { minutes: number; holidayMinutes: number; jobCents: number }>();
  for (const r of rows) {
    const w = weeks.get(weekStartOf(r.e.ymd)) ?? { minutes: 0, holidayMinutes: 0, jobCents: 0 };
    if (r.onHoliday) w.holidayMinutes += r.onSite + r.travel;
    else w.minutes += r.onSite + r.travel;
    weeks.set(weekStartOf(r.e.ymd), w);
  }
  for (const j of jobPay.values()) {
    const w = weeks.get(weekStartOf(j.ymd));
    if (w) w.jobCents += j.cents;
  }
  const weekRows = [...weeks.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, w]) => ({
      weekStart,
      ...w,
      overtimeMinutes: employee ? Math.max(0, w.minutes - rule.overtimeAfterMinutes) : 0,
    }));
  const overtimeMinutes = weekRows.reduce((s, w) => s + w.overtimeMinutes, 0);
  const holidayWorkedMinutes = weekRows.reduce((s, w) => s + w.holidayMinutes, 0);
  const totalMinutes = rows.reduce((s, r) => s + r.onSite + r.travel, 0);
  const regularMinutes = totalMinutes - overtimeMinutes - holidayWorkedMinutes;

  if (rule.type === "HOURLY") {
    const regularOnSite = regularMinutes - Math.min(travelMinutes, regularMinutes);
    const regularTravel = regularMinutes - regularOnSite;
    if (regularOnSite > 0)
      lines.push({
        code: "REG",
        label: "Regular hours",
        minutes: regularOnSite,
        rateCents: rate,
        amountCents: minutesPay(rate, regularOnSite),
        taxable: true,
      });
    if (regularTravel > 0)
      lines.push({
        code: "TRAVEL",
        label: "Travel time",
        minutes: regularTravel,
        rateCents: rate,
        amountCents: minutesPay(rate, regularTravel),
        taxable: true,
      });
    if (overtimeMinutes > 0) {
      const otRate = bps(rate, otMultiplier);
      lines.push({
        code: "OT",
        label: `Overtime (over ${rule.overtimeAfterMinutes / 60} h/week)`,
        minutes: overtimeMinutes,
        rateCents: otRate,
        amountCents: minutesPay(otRate, overtimeMinutes),
        taxable: true,
      });
    }
    if (holidayWorkedMinutes > 0) {
      const premium = bps(rate, 15000);
      lines.push({
        code: "STAT_PREMIUM",
        label: "Worked on a public holiday (1.5×)",
        minutes: holidayWorkedMinutes,
        rateCents: premium,
        amountCents: minutesPay(premium, holidayWorkedMinutes),
        taxable: true,
      });
    }
  } else {
    const jobs = [...jobPay.values()];
    const total = jobs.reduce((s, j) => s + j.cents, 0);
    if (total > 0)
      lines.push({
        code: rule.type === "PER_JOB" ? "PER_JOB" : "PERCENT",
        label:
          rule.type === "PER_JOB"
            ? `Per-job pay (${jobs.length} job${jobs.length === 1 ? "" : "s"})`
            : `${(rule.percentBps ?? 0) / 100}% of job value (${jobs.length} job${jobs.length === 1 ? "" : "s"})`,
        amountCents: total,
        taxable: true,
      });
    if (employee) {
      for (const w of weekRows) {
        if (!w.overtimeMinutes || !(w.minutes + w.holidayMinutes)) continue;
        // ESA piece-rate overtime: half the effective regular rate for each overtime hour.
        const effective = Math.floor(w.jobCents / ((w.minutes + w.holidayMinutes) / 60));
        const premium = bps(effective, otMultiplier - 10000);
        lines.push({
          code: "OT_PREMIUM",
          label: `Overtime premium, week of ${w.weekStart}`,
          minutes: w.overtimeMinutes,
          rateCents: premium,
          amountCents: minutesPay(premium, w.overtimeMinutes),
          taxable: true,
        });
      }
      if (holidayWorkedMinutes > 0) {
        const hours = totalMinutes / 60 || 1;
        const premium = bps(Math.floor(total / hours), 5000);
        lines.push({
          code: "STAT_PREMIUM",
          label: "Worked on a public holiday (premium)",
          minutes: holidayWorkedMinutes,
          rateCents: premium,
          amountCents: minutesPay(premium, holidayWorkedMinutes),
          taxable: true,
        });
      }
    }
  }

  if (employee) {
    for (const h of input.holidays) {
      const amount = Math.floor((h.baseCents + 10) / 20);
      if (amount > 0)
        lines.push({
          code: "STAT",
          label: `Public holiday pay — ${h.name}`,
          amountCents: amount,
          taxable: true,
        });
    }
  }

  for (const a of input.adjustments ?? []) {
    if (a.kind === "BONUS")
      lines.push({
        code: "BONUS",
        label: `Bonus: ${a.note}`,
        amountCents: a.amountCents,
        taxable: true,
      });
    if (a.kind === "REIMBURSEMENT")
      lines.push({
        code: "REIMBURSEMENT",
        label: `Reimbursement: ${a.note}`,
        amountCents: a.amountCents,
        taxable: false,
      });
    if (a.kind === "DEDUCTION")
      lines.push({
        code: "DEDUCTION",
        label: `Deduction: ${a.note}`,
        amountCents: -Math.abs(a.amountCents),
        taxable: false,
      });
  }
  const km = rows.reduce((s, r) => s + Math.max(0, r.e.mileageKm), 0);
  if (km > 0 && rule.mileageRateCents > 0)
    lines.push({
      code: "MILEAGE",
      label: `Mileage (${km} km)`,
      amountCents: km * rule.mileageRateCents,
      taxable: false,
    });
  const tips = rows.reduce((s, r) => s + Math.max(0, r.e.tipsCents), 0);
  if (tips > 0)
    lines.push({ code: "TIPS", label: "Tips (passed through)", amountCents: tips, taxable: true });

  const grossCents = lines.filter((l) => l.taxable).reduce((s, l) => s + l.amountCents, 0);
  const nonTaxableCents = lines
    .filter((l) => !l.taxable && l.amountCents > 0)
    .reduce((s, l) => s + l.amountCents, 0);
  const deductionsCents = -lines
    .filter((l) => l.amountCents < 0)
    .reduce((s, l) => s + l.amountCents, 0);
  return {
    lines,
    workedMinutes: totalMinutes,
    regularMinutes,
    overtimeMinutes,
    holidayWorkedMinutes,
    travelMinutes,
    grossCents,
    nonTaxableCents,
    deductionsCents,
    totalCents: grossCents + nonTaxableCents - deductionsCents,
    weeks: weekRows.map((w) => ({
      weekStart: w.weekStart,
      minutes: w.minutes + w.holidayMinutes,
      overtimeMinutes: w.overtimeMinutes,
    })),
  };
}

/** ESA public holiday pay base helper: wages + vacation pay in the 4 work weeks before. */
export const holidayPay = (fourWeekWagesCents: number) =>
  Math.floor((fourWeekWagesCents + 10) / 20);
