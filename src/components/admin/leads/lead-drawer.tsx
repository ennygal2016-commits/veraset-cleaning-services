"use client";

import { useRouter } from "next/navigation";

import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";

/** URL-driven drawer (?lead=…): closing navigates back to the board/table with the same filters. */
export function LeadDrawer({
  closeHref,
  title,
  description,
  children,
}: {
  closeHref: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  return (
    <Sheet open onOpenChange={(o) => !o && router.push(closeHref, { scroll: false })}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[600px]">
        {/* Labels the dialog without a second heading (the panel shows the visible h2). */}
        <SheetTitle asChild>
          <span className="sr-only">{title}</span>
        </SheetTitle>
        <SheetDescription className="sr-only">{description}</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  );
}
