import { Section, SectionHeading } from "@/components/marketing/section";
import { listTeam } from "@/server/services/content/community";

/** "Meet the team" on /about — published TeamBio rows (admin → Marketing → Team). Hidden when empty. */
export async function TeamSection() {
  const team = await listTeam();
  if (!team.length) return null;
  return (
    <Section tone="surface" labelledBy="team-title">
      <SectionHeading id="team-title" eyebrow="Our people" title="Meet the team" />
      <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {team.map((t) => (
          <li
            key={t.id}
            className="flex flex-col gap-3 rounded-card border border-line bg-surface p-6"
          >
            {t.photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={t.photo.src}
                alt=""
                width={t.photo.width ?? 96}
                height={t.photo.height ?? 96}
                loading="lazy"
                className="size-24 rounded-full object-cover"
              />
            ) : (
              <span
                aria-hidden
                className="flex size-24 items-center justify-center rounded-full bg-green-tint font-display text-3xl font-bold text-green-dark"
              >
                {t.name.charAt(0)}
              </span>
            )}
            <div>
              <h3 className="font-display text-xl font-bold text-ink">{t.name}</h3>
              <p className="text-[15px] font-medium text-green-dark">{t.role}</p>
            </div>
            <p className="text-[15px] leading-relaxed text-ink-2">{t.bio}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
