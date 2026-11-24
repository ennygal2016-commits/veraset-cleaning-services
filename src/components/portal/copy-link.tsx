"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";

import { Button } from "@/components/ui/button";

export function CopyLink({ url, label = "Copy link" }: { url: string; label?: string }) {
  const [copied, setCopied] = React.useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy your link", url);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <input
        readOnly
        value={url}
        aria-label="Your referral link"
        onFocus={(e) => e.currentTarget.select()}
        className="min-h-11 w-full rounded-input border border-line-strong bg-ground px-3 text-sm text-ink"
      />
      <Button size="sm" variant="secondary" onClick={copy} aria-live="polite">
        {copied ? <Check /> : <Copy />} {copied ? "Copied" : label}
      </Button>
    </div>
  );
}
