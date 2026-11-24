"use client";

import * as React from "react";
import Script from "next/script";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";
import { fieldClasses } from "@/components/ui/input";

/** Native <select> styled like our inputs — best for phones, screen readers and FormData. */
export const NativeSelect = React.forwardRef<HTMLSelectElement, React.ComponentProps<"select">>(
  function NativeSelect({ className, children, ...props }, ref) {
    return (
      <div className="relative">
        <select
          ref={ref}
          className={cn(fieldClasses, "min-h-12 cursor-pointer appearance-none pr-10", className)}
          {...props}
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute top-1/2 right-3.5 size-[18px] -translate-y-1/2 text-ink"
        />
      </div>
    );
  },
);

/** Native checkbox + label in a 44px row. */
export const CheckboxField = React.forwardRef<
  HTMLInputElement,
  React.ComponentProps<"input"> & { label: React.ReactNode; error?: string }
>(function CheckboxField({ label, error, id, className, ...props }, ref) {
  return (
    <div className={className}>
      <label
        htmlFor={id}
        className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5 text-[15px] leading-snug text-ink"
      >
        <input
          ref={ref}
          id={id}
          type="checkbox"
          value="true"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-0.5 size-5 shrink-0 cursor-pointer accent-green"
          {...props}
        />
        <span>{label}</span>
      </label>
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-coral">
          {error}
        </p>
      )}
    </div>
  );
});

/** Spam trap: invisible to people (and screen readers), irresistible to form bots. */
export function Honeypot() {
  return (
    <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
      <label htmlFor="website">Leave this field empty</label>
      <input
        id="website"
        name="website"
        type="text"
        tabIndex={-1}
        autoComplete="off"
        defaultValue=""
      />
    </div>
  );
}

/**
 * Cloudflare Turnstile (implicit rendering adds a "cf-turnstile-response" field to the form).
 * Rendered only when a site key is configured; the server skips verification in development.
 */
export function Turnstile() {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  if (!siteKey) return null;
  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" strategy="lazyOnload" />
      <div
        className="cf-turnstile"
        data-sitekey={siteKey}
        data-theme="light"
        data-size="flexible"
      />
    </>
  );
}

export function SuccessPanel({ title, children }: { title: string; children: React.ReactNode }) {
  const ref = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => ref.current?.focus(), []);
  return (
    <div
      role="status"
      className="flex flex-col gap-4 rounded-card border border-green/30 bg-green-tint p-8"
    >
      <h2 ref={ref} tabIndex={-1} className="font-display text-3xl font-bold text-ink outline-none">
        {title}
      </h2>
      <div className="text-[17px] leading-relaxed text-ink-2">{children}</div>
    </div>
  );
}
