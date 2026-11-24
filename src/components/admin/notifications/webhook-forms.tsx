"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  deleteWebhookAction,
  retryWebhookDeliveryAction,
  rotateWebhookSecretAction,
  saveWebhookAction,
  testWebhookAction,
} from "@/server/actions/notifications";

import { nativeSelectClass as sel } from "../leads/native-select";

/** New endpoint: URL, events (none = all). The signing secret is shown once. */
export function WebhookForm({ events }: { events: readonly string[] }) {
  const router = useRouter();
  const [secret, setSecret] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <div className="flex flex-col gap-3">
      <form
        aria-label="Add a webhook"
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          const form = e.currentTarget;
          start(async () => {
            const r = await saveWebhookAction({
              url: String(fd.get("url") ?? ""),
              description: String(fd.get("description") ?? ""),
              events: fd.getAll("events").map(String) as never,
            });
            if (!r.ok) return setError(r.error);
            setError(null);
            setSecret("secret" in r ? (r.secret ?? null) : null);
            form.reset();
            router.refresh();
          });
        }}
      >
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
          Endpoint URL
          <input
            name="url"
            type="url"
            required
            placeholder="https://hooks.zapier.com/…"
            className={sel}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
          Description
          <input name="description" maxLength={200} className={sel} />
        </label>
        <fieldset className="flex flex-col gap-1">
          <legend className="text-sm font-semibold text-ink-2">Events (none ticked = all)</legend>
          <div className="grid gap-1 sm:grid-cols-2">
            {events.map((e) => (
              <label key={e} className="flex min-h-11 items-center gap-2 font-mono text-sm">
                <input type="checkbox" name="events" value={e} className="size-5 accent-green" />{" "}
                {e}
              </label>
            ))}
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="font-medium text-coral">
            {error}
          </p>
        )}
        <Button type="submit" className="w-fit" disabled={pending}>
          {pending ? "Saving…" : "Add webhook"}
        </Button>
      </form>
      {secret && <SecretNotice secret={secret} />}
    </div>
  );
}

function SecretNotice({ secret }: { secret: string }) {
  return (
    <div
      role="status"
      className="rounded-xl border border-sun bg-sun-tint p-3 text-[15px] text-sun-ink"
    >
      Signing secret (shown once, store it in your integration):{" "}
      <code className="block font-mono break-all text-ink" data-testid="webhook-secret">
        {secret}
      </code>
    </div>
  );
}

export function WebhookActions({ id }: { id: string }) {
  const router = useRouter();
  const [secret, setSecret] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const run = (
    fn: () => Promise<{ ok: boolean; message?: string; error?: string; secret?: string }>,
  ) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error ?? "Failed");
      if (r.secret) setSecret(r.secret);
      toast.success(r.message ?? "Done");
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() => run(() => testWebhookAction(id))}
        >
          Send test
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => run(() => rotateWebhookSecretAction(id))}
        >
          New secret
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-coral"
          disabled={pending}
          onClick={() => {
            if (window.confirm("Delete this webhook? Deliveries stop immediately."))
              run(() => deleteWebhookAction(id));
          }}
        >
          Delete
        </Button>
      </div>
      {secret && <SecretNotice secret={secret} />}
    </div>
  );
}

export function RetryDeliveryButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await retryWebhookDeliveryAction(id);
          if (!r.ok) return void toast.error(r.error);
          toast.success(r.message ?? "Delivered");
          router.refresh();
        })
      }
    >
      Retry
    </Button>
  );
}
