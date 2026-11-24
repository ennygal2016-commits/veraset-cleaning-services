"use client";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";

/**
 * Tooltip + toast providers for the app areas (admin, portal, staff, auth, /dev).
 * Deliberately not in the root layout: the public marketing site doesn't use them, and keeping
 * them out saves ~45 KB of JavaScript on every marketing page.
 */
export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <TooltipProvider delayDuration={200}>
      {children}
      <Toaster />
    </TooltipProvider>
  );
}
