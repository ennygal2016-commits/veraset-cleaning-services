/**
 * Report catalogue (pure, client-safe): key, title, group, the permission that gates it and the
 * filters it accepts. Financial reports need reports.financial (FINANCE sees only these);
 * operational ones need reports.view. Team leads get their own team KPIs in the staff app.
 */
export type ReportPermission = "reports.view" | "reports.financial";

export type FilterSpec =
  | { key: "group"; label: string; options: [string, string][] }
  | { key: "basis"; label: string; options: [string, string][] }
  | { key: "granularity"; label: string; options: [string, string][] }
  | { key: "source"; label: string; options: [string, string][] }
  | { key: "method"; label: string; options: [string, string][] }
  | { key: "teamId" | "serviceId" | "periodId"; label: string; options: "dynamic" };

export type ReportDef = {
  key: string;
  title: string;
  group: "Revenue" | "Sales" | "Operations" | "Clients & quality" | "Finance";
  description: string;
  permission: ReportPermission;
  filters: FilterSpec[];
  /** No date range (point-in-time): receivables as of today */
  asOfToday?: boolean;
};

const GRANULARITY: FilterSpec = {
  key: "granularity",
  label: "Interval",
  options: [
    ["auto", "Automatic"],
    ["day", "Day"],
    ["week", "Week"],
    ["month", "Month"],
    ["quarter", "Quarter"],
  ],
};

export const LEAD_SOURCES: [string, string][] = [
  ["WEBSITE_FORM", "Website form"],
  ["BOOKING_ABANDONED", "Abandoned booking"],
  ["WAITLIST", "Waitlist"],
  ["PHONE", "Phone"],
  ["CHAT", "Chat"],
  ["REFERRAL", "Referral"],
  ["GOOGLE_LSA", "Google LSA"],
  ["FACEBOOK", "Facebook"],
  ["OTHER", "Other"],
];

export const PAYMENT_METHODS: [string, string][] = [
  ["CARD", "Card"],
  ["INTERAC", "e-Transfer"],
  ["CHEQUE", "Cheque"],
  ["CASH", "Cash"],
  ["ACCOUNT_CREDIT", "Account credit"],
  ["GIFT_CARD", "Gift card"],
];

export const REPORTS: ReportDef[] = [
  {
    key: "revenue",
    title: "Revenue",
    group: "Revenue",
    permission: "reports.financial",
    description:
      "Paid (cash) or invoiced (accrual) revenue by period, service, city or client type, with average job value.",
    filters: [
      {
        key: "basis",
        label: "Basis",
        options: [
          ["paid", "Paid invoices (by paid date)"],
          ["invoiced", "Invoiced (by issue date)"],
        ],
      },
      {
        key: "group",
        label: "Group by",
        options: [
          ["period", "Period"],
          ["service", "Service"],
          ["city", "City"],
          ["client_type", "Client type"],
        ],
      },
      GRANULARITY,
    ],
  },
  {
    key: "mrr",
    title: "Recurring revenue (MRR)",
    group: "Revenue",
    permission: "reports.financial",
    description: "Monthly recurring revenue from active plans, by month and frequency.",
    filters: [],
  },
  {
    key: "leads",
    title: "Lead funnel & sources",
    group: "Sales",
    permission: "reports.view",
    description:
      "Leads created in the range: how far they got, conversion by source, and cost per lead when ad spend is entered.",
    filters: [{ key: "source", label: "Source", options: [["", "All sources"], ...LEAD_SOURCES] }],
  },
  {
    key: "utilisation",
    title: "Staff utilisation & labour cost",
    group: "Operations",
    permission: "reports.view",
    description:
      "Billable (on-job) hours ÷ paid hours per cleaner; labour cost % of revenue for finance users.",
    filters: [{ key: "teamId", label: "Team", options: "dynamic" }],
  },
  {
    key: "job_hours",
    title: "Actual vs estimated hours",
    group: "Operations",
    permission: "reports.view",
    description: "Labour minutes worked vs estimated per completed visit, by service.",
    filters: [
      { key: "serviceId", label: "Service", options: "dynamic" },
      { key: "teamId", label: "Team", options: "dynamic" },
    ],
  },
  {
    key: "retention",
    title: "Retention & churn cohorts",
    group: "Clients & quality",
    permission: "reports.view",
    description:
      "Share of each first-clean cohort still booking in later months; monthly churn of recurring plans.",
    filters: [],
  },
  {
    key: "quality",
    title: "Ratings, complaints & re-cleans",
    group: "Clients & quality",
    permission: "reports.view",
    description: "Average rating, complaints and re-clean rate over time.",
    filters: [GRANULARITY],
  },
  {
    key: "receivables",
    title: "Receivables ageing",
    group: "Finance",
    permission: "reports.financial",
    description: "Open balances by client and days overdue, as of today.",
    filters: [],
    asOfToday: true,
  },
  {
    key: "payments",
    title: "Payments",
    group: "Finance",
    permission: "reports.financial",
    description: "Money received by method and period (refunds shown separately).",
    filters: [
      { key: "method", label: "Method", options: [["", "All methods"], ...PAYMENT_METHODS] },
      GRANULARITY,
    ],
  },
  {
    key: "refunds",
    title: "Refunds",
    group: "Finance",
    permission: "reports.financial",
    description: "Refunds issued, by method and reason.",
    filters: [],
  },
  {
    key: "hst",
    title: "HST collected",
    group: "Finance",
    permission: "reports.financial",
    description:
      "HST charged on invoices issued in the range, less HST on credit notes — the figure for your HST return.",
    filters: [],
  },
  {
    key: "payroll",
    title: "Payroll summary",
    group: "Finance",
    permission: "reports.financial",
    description: "Hours and pay per pay period (approved entries), and per person for one period.",
    filters: [{ key: "periodId", label: "Pay period", options: "dynamic" }],
  },
];

export const REPORT_BY_KEY = new Map(REPORTS.map((r) => [r.key, r]));

export function reportsFor(permissions: ReadonlySet<string> | readonly string[]): ReportDef[] {
  const held = new Set(permissions);
  return REPORTS.filter((r) => held.has(r.permission));
}

/** Allowed filter values only (unknown keys/values dropped); dynamic filters must look like ids. */
export function cleanFilters(
  def: ReportDef,
  raw: Record<string, string | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of def.filters) {
    const v = raw[f.key];
    if (!v) continue;
    if (f.options === "dynamic") {
      if (/^[0-9a-f-]{36}$/i.test(v)) out[f.key] = v.toLowerCase();
    } else if (f.options.some(([k]) => k === v)) out[f.key] = v;
  }
  return out;
}
