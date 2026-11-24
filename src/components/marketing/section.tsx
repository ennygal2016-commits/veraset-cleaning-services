import { cn } from "@/lib/utils";

const tones = { ground: "bg-ground", surface: "bg-surface", ink: "bg-ink text-on-ink" } as const;

/** Marketing section: 104px vertical rhythm (64px on phones), 1200px container. */
export function Section({
  tone = "ground",
  className,
  innerClassName,
  children,
  id,
  labelledBy,
}: {
  tone?: keyof typeof tones;
  className?: string;
  innerClassName?: string;
  children: React.ReactNode;
  id?: string;
  labelledBy?: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={labelledBy}
      className={cn("section-y", tones[tone], className)}
    >
      <div className={cn("container-marketing", innerClassName)}>{children}</div>
    </section>
  );
}

export function SectionHeading({
  id,
  eyebrow,
  title,
  intro,
  action,
  align = "left",
  onInk = false,
  as: Tag = "h2",
}: {
  id?: string;
  eyebrow?: string;
  title: string;
  intro?: React.ReactNode;
  action?: React.ReactNode;
  align?: "left" | "center";
  onInk?: boolean;
  as?: "h1" | "h2";
}) {
  return (
    <div
      className={cn(
        "mb-10 flex flex-wrap items-end justify-between gap-6 sm:mb-12",
        align === "center" && "flex-col items-center text-center",
      )}
    >
      <div className={cn("flex max-w-3xl flex-col gap-3", align === "center" && "items-center")}>
        {eyebrow && <p className={cn("eyebrow", onInk ? "text-sun" : "text-green")}>{eyebrow}</p>}
        <Tag
          id={id}
          className={cn(
            "font-display text-[34px] leading-[1.06] font-bold sm:text-[48px]",
            onInk ? "text-on-ink" : "text-ink",
          )}
        >
          {title}
        </Tag>
        {intro && (
          <div
            className={cn("text-lg leading-relaxed", onInk ? "text-on-ink-muted" : "text-ink-2")}
          >
            {intro}
          </div>
        )}
      </div>
      {action}
    </div>
  );
}
