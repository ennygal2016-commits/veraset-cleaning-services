import Link from "next/link";
import { ShieldX } from "lucide-react";

import { logoutAction } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";

/** 403 screen — used by app/forbidden.tsx (forbidden()) and /access-denied (middleware rewrite). */
export function AccessDenied({ homeHref }: { homeHref: string | null }) {
  return (
    <div className="flex min-h-dvh flex-col bg-ground px-5 py-8 sm:px-10">
      <header>
        <Logo href="/" />
      </header>
      <main id="main" className="flex flex-1 items-center justify-center">
        <div className="flex max-w-md flex-col items-center gap-5 text-center">
          <span
            className="grid size-16 place-items-center rounded-2xl bg-coral-tint text-coral"
            aria-hidden
          >
            <ShieldX className="size-8" />
          </span>
          <p className="eyebrow text-coral">Error 403</p>
          <h1 className="font-display text-4xl font-bold text-ink">
            You don&apos;t have access to this page
          </h1>
          <p className="text-[17px] text-ink-2">
            Your account doesn&apos;t include this area. If you think that&apos;s a mistake, ask the
            office to check your role.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            {homeHref && (
              <Button asChild size="lg">
                <Link href={homeHref}>Go to my home page</Link>
              </Button>
            )}
            <form action={logoutAction}>
              <Button type="submit" variant="secondary" size="lg">
                Sign in as someone else
              </Button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
