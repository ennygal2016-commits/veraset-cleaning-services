"use client";

import * as React from "react";

import { secondaryBtn } from "@/components/admin/marketing/ui";
import { testIntegrationAction } from "@/server/actions/settings";

export function IntegrationTest({ integration, name }: { integration: string; name: string }) {
  const [pending, start] = React.useTransition();
  const [result, setResult] = React.useState<{ ok: boolean; message: string } | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className={secondaryBtn}
        disabled={pending}
        onClick={() => start(async () => setResult(await testIntegrationAction(integration)))}
      >
        {pending ? "Testing…" : `Test ${name}`}
      </button>
      <p
        role="status"
        className={
          result
            ? result.ok
              ? "text-sm font-semibold text-green-dark"
              : "text-sm font-semibold text-coral"
            : "sr-only"
        }
      >
        {result ? `${result.ok ? "Passed" : "Failed"}: ${result.message}` : ""}
      </p>
    </div>
  );
}
