import { cn } from "@/lib/utils";

/** Titled admin card (section labelled by its heading). */
export function Card({
  title,
  children,
  action,
  className,
}: {
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  const id = `card-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section
      aria-labelledby={id}
      className={cn("rounded-card-admin border border-line bg-surface p-5 shadow-card", className)}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id={id} className="font-display text-lg font-bold text-ink">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
