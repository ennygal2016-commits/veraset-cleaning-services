import * as React from "react";

import { cn } from "@/lib/utils";

import { Label } from "./label";

type FormFieldProps = {
  id: string;
  label: string;
  error?: string;
  hint?: React.ReactNode;
  /** Right-aligned element on the label row (e.g. a "Forgot?" link). */
  labelAction?: React.ReactNode;
  className?: string;
  /** The control. It receives id, aria-invalid and aria-describedby automatically. */
  children: React.ReactElement<React.InputHTMLAttributes<HTMLInputElement>>;
};

/** Label + control + hint/error, wired for screen readers (WCAG 1.3.1, 3.3.1). */
export function FormField({
  id,
  label,
  error,
  hint,
  labelAction,
  className,
  children,
}: FormFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={id}>{label}</Label>
        {labelAction}
      </div>
      {React.cloneElement(children, {
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": describedBy,
      })}
      {hint && !error && (
        <p id={hintId} className="text-sm text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-sm font-medium text-coral">
          {error}
        </p>
      )}
    </div>
  );
}

/** Form-level message (error or success) announced to screen readers. */
export function FormMessage({
  tone = "error",
  children,
}: {
  tone?: "error" | "success" | "info";
  children: React.ReactNode;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-xl px-4 py-3 text-[15px] font-medium",
        tone === "error" && "bg-coral-tint text-coral",
        tone === "success" && "bg-green-tint text-green-dark",
        tone === "info" && "bg-blue-tint text-blue",
      )}
    >
      {children}
    </div>
  );
}
