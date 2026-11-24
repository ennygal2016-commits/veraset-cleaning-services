import { CmsPageView, cmsMetadata } from "@/components/marketing/cms-page";
import { CareersForm } from "@/components/marketing/forms/careers-form";
import { Section } from "@/components/marketing/section";
import { openRolesSchema } from "@/lib/content/settings";
import { getPage } from "@/server/services/content/site";

export const revalidate = 3600;

export const generateMetadata = () =>
  cmsMetadata("careers", "/careers", {
    title: "Cleaning Jobs in Sudbury & Area",
    description: "Steady hours, local routes, training and fair pay.",
  });

export default async function CareersPage() {
  const rolesPage = await getPage("fragments/open-roles");
  const roles = openRolesSchema.safeParse(rolesPage?.blocks).data ?? [];
  return (
    <CmsPageView
      slug="careers"
      path="/careers"
      name="Careers"
      eyebrow="Careers"
      fallbackTitle="Careers"
    >
      <Section
        tone="surface"
        labelledBy="roles-title"
        innerClassName="grid gap-12 lg:grid-cols-[1fr_1.4fr]"
      >
        <div>
          <h2 id="roles-title" className="mb-6 font-display text-[32px] font-bold text-ink">
            Open roles
          </h2>
          {roles.length ? (
            <ul className="flex flex-col gap-4">
              {roles.map((r) => (
                <li key={r.title} className="rounded-card bg-ground p-6">
                  <h3 className="font-display text-xl font-bold text-ink">{r.title}</h3>
                  <p className="mt-1 text-sm font-semibold text-green-dark">
                    {r.type} · {r.location}
                  </p>
                  <p className="mt-3 text-[15px] text-ink-2">{r.summary}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-ink-2">
              No open roles right now — apply anyway and we&apos;ll keep your résumé on file.
            </p>
          )}
        </div>
        <div>
          <h2 className="mb-6 font-display text-[32px] font-bold text-ink">Apply</h2>
          <CareersForm roles={roles.length ? roles.map((r) => r.title) : ["General application"]} />
        </div>
      </Section>
    </CmsPageView>
  );
}
