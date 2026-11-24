import { cn } from "@/lib/utils";

type ProgressStepsProps = {
  steps: string[];
  /** Zero-based index of the current step. */
  current: number;
  className?: string;
};

/** Booking wizard progress: a bar per step with a label underneath. */
export function ProgressSteps({ steps, current, className }: ProgressStepsProps) {
  return (
    <nav aria-label="Progress" className={className}>
      <p className="sr-only">
        Step {current + 1} of {steps.length}: {steps[current]}
      </p>
      <ol
        className="grid gap-2.5"
        style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
      >
        {steps.map((step, i) => {
          const state = i < current ? "complete" : i === current ? "current" : "upcoming";
          return (
            <li
              key={step}
              aria-current={state === "current" ? "step" : undefined}
              className="flex flex-col gap-2.5"
            >
              <span
                aria-hidden
                className={cn("h-1.5 rounded-pill", state === "upcoming" ? "bg-line" : "bg-green")}
              />
              <span
                className={cn(
                  "truncate text-sm",
                  state === "current" ? "font-semibold text-ink" : "font-medium text-ink-muted",
                  state !== "current" && "max-sm:sr-only",
                )}
              >
                {step}
                {state === "complete" && <span className="sr-only"> (completed)</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
