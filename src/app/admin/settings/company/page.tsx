import { HolidayManager, HoursForm } from "@/components/admin/settings/company-forms";
import { SettingForm } from "@/components/admin/settings/setting-form";
import { PageHeader } from "@/components/ui/page-header";
import { TIME_ZONES } from "@/lib/settings/schemas";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { listHolidays, logoChoices } from "@/server/services/settings/company";
import { readSettings } from "@/server/services/settings/store";

export const metadata = { title: "Company settings" };
const card = "flex flex-col gap-4 rounded-card-admin border border-line bg-surface p-5";

export default async function CompanySettingsPage() {
  const user = await requirePermission("settings.view", { resource: "/admin/settings/company" });
  const canEdit = can(user, "settings.manage");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(
    new Date(),
  );
  const [s, holidays, logos] = await Promise.all([
    readSettings(["company.profile", "company.hours", "tax"]),
    listHolidays(`${today.slice(0, 4)}-01-01`),
    logoChoices(),
  ]);
  const profile = s["company.profile"] as Record<string, unknown>;
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Company"
        description="Shown on the website, invoices, quotes and emails."
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Company" },
        ]}
      />
      <section aria-labelledby="profile-h" className={card}>
        <h2 id="profile-h" className="font-display text-lg font-bold text-ink">
          Company profile
        </h2>
        <SettingForm
          settingKey="company.profile"
          canEdit={canEdit}
          value={profile}
          fields={[
            { name: "name", label: "Business name", kind: "text", required: true, maxLength: 120 },
            {
              name: "legalName",
              label: "Legal name",
              kind: "text",
              maxLength: 160,
              hint: "If different (shown on invoices)",
            },
            { name: "phone", label: "Phone", kind: "tel", maxLength: 30 },
            { name: "email", label: "Email", kind: "email" },
            {
              name: "hstNumber",
              label: "HST number",
              kind: "text",
              maxLength: 40,
              hint: "e.g. 123456789 RT0001 — printed on invoices",
            },
            { name: "street", label: "Street address", kind: "text", maxLength: 160 },
            { name: "city", label: "City", kind: "text", maxLength: 80 },
            { name: "postalCode", label: "Postal code", kind: "text", maxLength: 7 },
            {
              name: "timezone",
              label: "Time zone",
              kind: "select",
              options: TIME_ZONES.map((z) => ({
                value: z,
                label: z.replace("America/", "").replace("_", " "),
              })),
              hint: "Times are stored in UTC and shown in this zone",
            },
            {
              name: "logoMediaId",
              label: "Logo",
              kind: "select",
              options: [
                { value: "", label: "Built-in Brightnest logo" },
                ...logos.map((l) => ({ value: l.id, label: l.alt || l.filename })),
              ],
              hint: "Upload images in Marketing → Media",
            },
          ]}
        />
      </section>
      <section aria-labelledby="hours-h" className={card}>
        <div>
          <h2 id="hours-h" className="font-display text-lg font-bold text-ink">
            Business hours
          </h2>
          <p className="text-ink-2">Online booking offers arrival windows inside these hours.</p>
        </div>
        <HoursForm
          value={s["company.hours"] as Record<string, [number, number] | null>}
          canEdit={canEdit}
        />
      </section>
      <section aria-labelledby="tax-h" className={card}>
        <h2 id="tax-h" className="font-display text-lg font-bold text-ink">
          Sales tax
        </h2>
        <SettingForm
          settingKey="tax"
          canEdit={canEdit}
          value={s.tax as Record<string, unknown>}
          columns={3}
          fields={[
            { name: "name", label: "Tax name", kind: "text", required: true, maxLength: 20 },
            { name: "rateBps", label: "Rate", kind: "percent", min: 0, max: 100 },
            { name: "province", label: "Province", kind: "text", required: true, maxLength: 2 },
          ]}
        />
      </section>
      <section aria-labelledby="hol-h" className={card}>
        <div>
          <h2 id="hol-h" className="font-display text-lg font-bold text-ink">
            Holidays
          </h2>
          <p className="text-ink-2">
            Statutory holidays drive holiday pay and the holiday surcharge. &ldquo;Closed&rdquo;
            days offer no booking slots.
          </p>
        </div>
        <HolidayManager
          items={holidays.map((h) => ({
            id: h.id,
            date: h.date.toISOString().slice(0, 10),
            name: h.name,
            isStatutory: h.isStatutory,
            closed: h.closed,
          }))}
          canEdit={canEdit}
        />
      </section>
    </div>
  );
}
