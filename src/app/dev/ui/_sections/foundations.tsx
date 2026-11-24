import { cn } from "@/lib/utils";
import { Logo, LogoMark } from "@/components/ui/logo";

import { Demo, Section } from "./section";

const colours = [
  ["ink", "bg-ink", "#0B2230"],
  ["ink-2", "bg-ink-2", "#3C5260"],
  ["ink-muted", "bg-ink-muted", "#5B6E7A"],
  ["line", "bg-line", "#E3E9EC"],
  ["line-strong", "bg-line-strong", "#CFD9DD"],
  ["ground", "bg-ground", "#F5F8F7"],
  ["admin-ground", "bg-admin-ground", "#F2F5F4"],
  ["surface", "bg-surface", "#FFFFFF"],
  ["green", "bg-green", "#0E7C66"],
  ["green-dark", "bg-green-dark", "#0A5F4E"],
  ["green-tint", "bg-green-tint", "#E3F3EE"],
  ["sun", "bg-sun", "#FFC94A"],
  ["sun-tint", "bg-sun-tint", "#FFF4D6"],
  ["coral", "bg-coral", "#C2410C"],
  ["coral-tint", "bg-coral-tint", "#FDECE3"],
  ["blue", "bg-blue", "#1D4ED8"],
  ["blue-tint", "bg-blue-tint", "#E6EDFD"],
] as const;

const radii = [
  ["rounded-input", "12px"],
  ["rounded-card-admin", "16px"],
  ["rounded-card", "20px"],
  ["rounded-pill", "999px"],
] as const;

const shadows = ["shadow-card", "shadow-raised", "shadow-pop", "shadow-float"] as const;

export function FoundationsDemo() {
  return (
    <Section id="foundations" title="Foundations">
      <Demo title="Colour tokens" className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {colours.map(([name, bg, hex]) => (
          <div key={name} className="overflow-hidden rounded-xl border border-line bg-surface">
            <div className={cn("h-16 border-b border-line", bg)} />
            <div className="px-3 py-2">
              <p className="text-sm font-semibold">{name}</p>
              <p className="text-xs text-ink-muted uppercase">{hex}</p>
            </div>
          </div>
        ))}
      </Demo>

      <Demo title="Typography" className="flex-col items-start gap-4">
        <p className="font-display text-6xl leading-[1.02] font-bold">A spotless space.</p>
        <p className="font-display text-4xl font-bold">Display 700 — Bricolage Grotesque</p>
        <p className="font-display text-2xl font-semibold">Display 600 — section titles</p>
        <p className="eyebrow text-green">Eyebrow label</p>
        <p className="max-w-xl text-lg text-ink-2">
          Body 400 — Inter. Regular, deep and office cleaning by vetted, insured local cleaners.
        </p>
        <p className="text-[15px] font-medium">Body 500 — navigation and controls</p>
        <p className="text-[15px] font-semibold">Body 600 — labels and emphasis</p>
        <p className="text-sm text-ink-muted">Muted 14px — helper text and metadata</p>
      </Demo>

      <div className="grid gap-8 md:grid-cols-2">
        <Demo title="Radii">
          {radii.map(([cls, px]) => (
            <div
              key={cls}
              className={cn(
                "grid size-24 place-items-center border-2 border-green bg-green-tint text-xs font-semibold",
                cls,
              )}
            >
              {px}
            </div>
          ))}
        </Demo>
        <Demo title="Shadows">
          {shadows.map((s) => (
            <div
              key={s}
              className={cn(
                "grid size-24 place-items-center rounded-xl bg-surface text-xs font-semibold",
                s,
              )}
            >
              {s.replace("shadow-", "")}
            </div>
          ))}
        </Demo>
      </div>

      <Demo title="Logo">
        <Logo />
        <Logo size="sm" />
        <div className="rounded-xl bg-ink p-4">
          <Logo variant="dark" />
        </div>
        <LogoMark />
      </Demo>
    </Section>
  );
}
