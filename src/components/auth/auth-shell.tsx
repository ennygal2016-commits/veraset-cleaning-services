import { AppProviders } from "@/components/shell/app-providers";
import { Logo } from "@/components/ui/logo";

/**
 * Split sign-in layout from the design canvas ("Sign in"): form on the left, ink panel with the
 * green + sun shapes on the right (hidden below 1024px).
 */
export function AuthShell({
  title,
  description,
  children,
  panelEyebrow = "Your account",
  panelTitle = "Reschedule, pay and rate your clean, all in one place.",
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  panelEyebrow?: string;
  panelTitle?: string;
}) {
  return (
    <AppProviders>
      <div className="grid min-h-dvh bg-ground lg:grid-cols-2">
        <div className="flex flex-col px-5 py-8 sm:px-10">
          <header>
            <Logo href="/" />
          </header>
          <main id="main" className="flex flex-1 items-center justify-center py-10">
            <div className="flex w-full max-w-[400px] flex-col gap-6">
              <div className="flex flex-col gap-2.5">
                <h1 className="font-display text-[40px] leading-[1.05] font-bold text-ink">
                  {title}
                </h1>
                {description && (
                  <div className="text-[17px] leading-snug text-ink-2">{description}</div>
                )}
              </div>
              {children}
            </div>
          </main>
        </div>
        <aside aria-hidden className="relative hidden overflow-hidden bg-ink lg:block">
          <div className="absolute -top-[18%] -right-[12%] aspect-square w-[78%] rounded-full bg-green" />
          <div className="absolute top-[29%] right-[17%] aspect-square w-[30%] rounded-full bg-sun" />
          <div className="absolute right-14 bottom-14 left-14 flex flex-col gap-4">
            <p className="eyebrow text-sun">{panelEyebrow}</p>
            <p className="max-w-[480px] font-display text-[38px] leading-[1.1] font-bold tracking-[-0.02em] text-on-ink">
              {panelTitle}
            </p>
          </div>
        </aside>
      </div>
    </AppProviders>
  );
}

/** "──── or ────" divider. */
export function OrDivider() {
  return (
    <div
      className="flex items-center gap-4 text-sm text-ink-muted"
      role="separator"
      aria-label="or"
    >
      <span className="h-px flex-1 bg-line" />
      or
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}
