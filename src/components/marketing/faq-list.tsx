import { Minus, Plus } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * FAQ accordion on native <details>/<summary>: keyboard and screen-reader support for free,
 * works without JavaScript, and adds nothing to the page's JS bundle.
 */
export function FaqList({
  faqs,
  firstOpen = true,
  className,
}: {
  faqs: { question: string; answer: string }[];
  firstOpen?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("border-t border-line", className)}>
      {faqs.map((f, i) => (
        <details
          key={f.question}
          open={firstOpen && i === 0}
          className="group border-b border-line"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-6 py-5 text-left text-lg font-semibold text-ink marker:hidden [&::-webkit-details-marker]:hidden">
            {f.question}
            <span
              aria-hidden
              className="grid size-9 shrink-0 place-items-center rounded-full bg-neutral-tint text-ink transition-colors group-open:bg-green group-open:text-white"
            >
              <Plus className="size-4 group-open:hidden" />
              <Minus className="hidden size-4 group-open:block" />
            </span>
          </summary>
          <p className="max-w-3xl pr-14 pb-6 text-[16px] leading-relaxed text-ink-2">{f.answer}</p>
        </details>
      ))}
    </div>
  );
}
