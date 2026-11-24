import { Breadcrumbs, type Crumb } from "./breadcrumbs";

/** Inner-page header: breadcrumbs, eyebrow, H1 and intro. */
export function PageHero({
  crumbs,
  eyebrow,
  title,
  intro,
  children,
}: {
  crumbs: Crumb[];
  eyebrow?: string;
  title: string;
  intro?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="pt-8 pb-12 sm:pt-10 sm:pb-16">
      <div className="container-marketing">
        <Breadcrumbs items={crumbs} />
        <div className="flex max-w-3xl flex-col gap-4">
          {eyebrow && <p className="eyebrow text-green">{eyebrow}</p>}
          <h1 className="font-display text-[40px] leading-[1.04] font-bold text-ink sm:text-[60px]">
            {title}
          </h1>
          {intro && <div className="text-lg leading-relaxed text-ink-2 sm:text-xl">{intro}</div>}
          {children}
        </div>
      </div>
    </header>
  );
}
