/**
 * Typed permission catalogue + default role matrix (PRD §3 "Permissions matrix").
 * Keys are "module.action". Seeded into Permission / RolePermission; checked with can().
 * Row-level scoping ("own" jobs for cleaners, "team" for leads, assigned locations for client
 * contacts) is enforced in services, on top of these module grants.
 */

export const PERMISSIONS = [
  // Areas (route groups)
  { key: "admin.access", description: "Use the admin back office (/admin)" },
  { key: "portal.access", description: "Use the client portal (/account)" },
  { key: "staffapp.access", description: "Use the cleaner app (/staff)" },
  // Client portal modules (row scoping to the client's own records is enforced in services)
  { key: "portal.billing", description: "Portal: invoices, payments, saved cards and auto-pay" },
  { key: "portal.quotes", description: "Portal: view and e-sign quotes" },
  // Modules
  { key: "dashboard.view", description: "View the admin dashboard" },
  { key: "leads.view", description: "View leads and quotes" },
  { key: "leads.edit", description: "Create and edit leads and quotes" },
  { key: "clients.view", description: "View clients and properties" },
  { key: "clients.edit", description: "Create and edit clients and properties" },
  { key: "clients.export", description: "Import/export clients (CSV)" },
  { key: "jobs.view", description: "View bookings and jobs" },
  {
    key: "pricing.override",
    description: "Override the calculated price on a booking (reason required, audited)",
  },
  { key: "jobs.edit", description: "Create, edit and cancel jobs" },
  { key: "schedule.view", description: "View the schedule" },
  { key: "schedule.edit", description: "Assign and move jobs, publish the schedule" },
  { key: "staff.view", description: "View staff profiles" },
  { key: "staff.edit", description: "Edit staff profiles, documents and availability" },
  { key: "timesheets.view", description: "View timesheets" },
  { key: "timesheets.edit", description: "Correct and approve timesheets" },
  { key: "payroll.view", description: "View pay periods and payroll exports" },
  { key: "payroll.export", description: "Lock pay periods and generate payroll exports" },
  { key: "invoices.view", description: "View invoices and payments" },
  { key: "invoices.edit", description: "Create, send and void invoices; record payments" },
  { key: "invoices.refund", description: "Issue refunds and credit notes" },
  { key: "inventory.view", description: "View inventory, equipment and keys" },
  { key: "inventory.edit", description: "Manage stock, purchase orders, equipment and keys" },
  { key: "inventory.request", description: "Request supplies" },
  { key: "quality.view", description: "View checklists, inspections and incidents" },
  { key: "quality.edit", description: "Run inspections; manage incidents and checklist templates" },
  { key: "support.view", description: "View support tickets" },
  { key: "support.edit", description: "Reply to, assign and resolve tickets" },
  { key: "cms.view", description: "View website content" },
  { key: "cms.edit", description: "Edit pages, blog, FAQs, reviews and promos" },
  {
    key: "marketing.send",
    description: "Send email campaigns and sync audiences to Mailchimp/Brevo",
  },
  {
    key: "referrals.manage",
    description: "Approve or reject flagged referrals; manage gift cards",
  },
  { key: "reports.view", description: "View operational reports" },
  { key: "reports.financial", description: "View financial reports" },
  { key: "reports.team", description: "Staff app: KPIs for the teams you lead" },
  { key: "settings.view", description: "View settings" },
  { key: "settings.manage", description: "Edit company settings, pricing, zones and policies" },
  { key: "roles.manage", description: "Manage users, roles and permissions" },
  { key: "audit.view", description: "View the audit log" },
  // Sensitive fields — separate grant, every use is audited (PRD §3)
  {
    key: "property.access.reveal",
    description: "Reveal property access and alarm codes",
    sensitive: true,
  },
  {
    key: "staff.sensitive.reveal",
    description: "Reveal staff SIN and banking details",
    sensitive: true,
  },
] as const satisfies readonly { key: string; description: string; sensitive?: boolean }[];

export type Permission = (typeof PERMISSIONS)[number]["key"];

export const SYSTEM_ROLES = {
  OWNER: {
    name: "Owner",
    requires2fa: true,
    description: "Everything, including settings, roles, pricing and audit log",
  },
  OFFICE_MANAGER: {
    name: "Office manager",
    requires2fa: true,
    description: "Leads, quotes, bookings, scheduling, clients, support",
  },
  FINANCE: {
    name: "Finance",
    requires2fa: true,
    description: "Invoices, payments, refunds, payroll exports, financial reports",
  },
  TEAM_LEAD: {
    name: "Team lead",
    requires2fa: false,
    description: "Cleaner + inspections, team schedule and timesheets",
  },
  CLEANER: {
    name: "Cleaner",
    requires2fa: false,
    description: "Own shifts, check-in/out, checklists, photos, requests",
  },
  CLIENT: {
    name: "Client",
    requires2fa: false,
    description: "Bookings, invoices, ratings and tickets for their account",
  },
  CLIENT_CONTACT: {
    name: "Client contact",
    requires2fa: false,
    description: "Client access limited to assigned locations",
  },
} as const;

export type RoleKey = keyof typeof SYSTEM_ROLES;

const ALL = PERMISSIONS.map((p) => p.key) as Permission[];

/**
 * PRD §3 matrix (V = view, E = edit):
 *                        Cleaner  Lead        Office  Finance    Owner
 * Leads & quotes           —      —            E       V          E
 * Clients & properties     own    team         E       V          E
 * Bookings & schedule      own    team E       E       V          E
 * Staff profiles           own    team V       E       V          E
 * Timesheets               own    team E       E       V          E
 * Payroll export           —      —            V       E          E
 * Invoices & payments      —      —            V       E          E
 * Inventory                req    req + V      E       V          E
 * Support tickets          own    team         E       V          E
 * Website CMS              —      —            E       —          E
 * Reports                  —      team KPIs    E       financial  All
 * Settings, roles, pricing —      —            —       —          E
 */
const MATRIX: Record<RoleKey, Permission[]> = {
  OWNER: ALL.filter((p) => !p.startsWith("portal.") && p !== "staffapp.access"),
  OFFICE_MANAGER: [
    "admin.access",
    "dashboard.view",
    "leads.view",
    "leads.edit",
    "clients.view",
    "clients.edit",
    "clients.export",
    "property.access.reveal",
    "jobs.view",
    "jobs.edit",
    "pricing.override",
    "schedule.view",
    "schedule.edit",
    "staff.view",
    "staff.edit",
    "timesheets.view",
    "timesheets.edit",
    "payroll.view",
    "invoices.view",
    "inventory.view",
    "inventory.edit",
    "quality.view",
    "quality.edit",
    "support.view",
    "support.edit",
    "cms.view",
    "cms.edit",
    "marketing.send",
    "referrals.manage",
    "reports.view",
  ],
  FINANCE: [
    "admin.access",
    "dashboard.view",
    "leads.view",
    "clients.view",
    "jobs.view",
    "schedule.view",
    "staff.view",
    "timesheets.view",
    "payroll.view",
    "payroll.export",
    "invoices.view",
    "invoices.edit",
    "invoices.refund",
    "inventory.view",
    "quality.view",
    "support.view",
    "reports.financial",
    "staff.sensitive.reveal",
    "referrals.manage",
  ],
  TEAM_LEAD: [
    "staffapp.access",
    "jobs.view",
    "schedule.view",
    "schedule.edit",
    "staff.view",
    "timesheets.view",
    "timesheets.edit",
    "inventory.view",
    "inventory.request",
    "quality.view",
    "quality.edit",
    "support.view",
    "reports.team",
    "property.access.reveal",
  ],
  CLEANER: [
    "staffapp.access",
    "jobs.view",
    "schedule.view",
    "timesheets.view",
    "inventory.request",
    "property.access.reveal",
  ],
  CLIENT: ["portal.access", "portal.billing", "portal.quotes"],
  CLIENT_CONTACT: ["portal.access"],
};

export const ROLE_PERMISSIONS = Object.fromEntries(
  Object.entries(MATRIX).map(([role, keys]) => [role, [...new Set(keys)]]),
) as Record<RoleKey, Permission[]>;

const KNOWN = new Set<string>(ALL);
export function isPermission(value: string): value is Permission {
  return KNOWN.has(value);
}
