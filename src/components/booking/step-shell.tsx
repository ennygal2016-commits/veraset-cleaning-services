import type * as React from "react";

/** Step title (focused on step change so screen readers announce the new step) + intro line. */
export function StepHeading({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div>
      <h1
        id="booking-step-heading"
        tabIndex={-1}
        className="font-display text-[30px] leading-tight font-bold text-ink outline-none sm:text-[36px]"
      >
        {title}
      </h1>
      {children && <p className="mt-2 text-base text-ink-2">{children}</p>}
    </div>
  );
}

export function StepFooter({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-8 flex flex-wrap items-center justify-end gap-3 border-t border-line pt-6">
      {children}
    </div>
  );
}

export function SectionLabel({ children, id }: { children: React.ReactNode; id?: string }) {
  return (
    <p id={id} className="text-xs font-semibold tracking-[0.08em] text-ink-muted uppercase">
      {children}
    </p>
  );
}
