"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { RotateCcw, Send } from "lucide-react";
import { toast } from "sonner";

import { CHANNEL_LABEL, type NotifyChannel } from "@/lib/notify-events";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  previewTemplateAction,
  resetTemplateAction,
  saveTemplateAction,
  sendTestAction,
  toggleChannelAction,
} from "@/server/actions/notifications";

import { nativeSelectClass as sel } from "../leads/native-select";

type Tpl = {
  channel: NotifyChannel;
  subject: string;
  body: string;
  enabled: boolean;
  edited: boolean;
};
type Preview = { subject: string; text: string; html: string | null; segments: number } | null;

/** On/off switch for one channel of an event (events list). */
export function ChannelToggle({
  event,
  channel,
  enabled,
  canManage,
  label,
}: {
  event: string;
  channel: NotifyChannel;
  enabled: boolean;
  canManage: boolean;
  label: string;
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ink-2">
      <Switch
        checked={enabled}
        disabled={!canManage || pending}
        aria-label={`${label}: ${CHANNEL_LABEL[channel]}`}
        onCheckedChange={(on) =>
          start(async () => {
            const r = await toggleChannelAction(event, channel, on);
            if (!r.ok) return void toast.error(r.error);
            toast.success(r.message ?? "Saved");
            router.refresh();
          })
        }
      />
      {CHANNEL_LABEL[channel]}
    </label>
  );
}

/** One event's templates: channel tabs, subject/body with variable chips, live preview, test send, reset. */
export function TemplateEditor({
  event,
  label,
  templates,
  variables,
  canManage,
}: {
  event: string;
  label: string;
  templates: Tpl[];
  variables: string[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [channel, setChannel] = React.useState<NotifyChannel>(templates[0]!.channel);
  const [drafts, setDrafts] = React.useState<Record<string, Tpl>>(() =>
    Object.fromEntries(templates.map((t) => [t.channel, t])),
  );
  const [preview, setPreview] = React.useState<Preview>(null);
  const [pending, start] = React.useTransition();
  const body = React.useRef<HTMLTextAreaElement>(null);
  const subject = React.useRef<HTMLInputElement>(null);
  const lastFocus = React.useRef<"subject" | "body">("body");
  const t = drafts[channel]!;
  const set = (patch: Partial<Tpl>) =>
    setDrafts((d) => ({ ...d, [channel]: { ...d[channel]!, ...patch } }));

  React.useEffect(() => {
    const id = window.setTimeout(
      async () => setPreview(await previewTemplateAction(event, channel, t.subject, t.body)),
      300,
    );
    return () => window.clearTimeout(id);
  }, [event, channel, t.subject, t.body]);

  const insert = (v: string) => {
    const token = `{{${v}}}`;
    const el =
      lastFocus.current === "subject" && channel !== "SMS" ? subject.current : body.current;
    if (!el) return;
    const from = el.selectionStart ?? el.value.length;
    const to = el.selectionEnd ?? from;
    const next = el.value.slice(0, from) + token + el.value.slice(to);
    set(lastFocus.current === "subject" && channel !== "SMS" ? { subject: next } : { body: next });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(from + token.length, from + token.length);
    });
  };
  const run = (
    fn: () => Promise<{ ok: boolean; message?: string; error?: string }>,
    after?: () => void,
  ) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error ?? "Failed");
      toast.success(r.message ?? "Done");
      after?.();
      router.refresh();
    });

  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <section
        aria-label={`Edit ${label}`}
        className="flex flex-col gap-4 rounded-card-admin border border-line bg-surface p-4"
      >
        <div role="tablist" aria-label="Channel" className="flex flex-wrap gap-1">
          {templates.map((x) => (
            <button
              key={x.channel}
              type="button"
              role="tab"
              aria-selected={channel === x.channel}
              onClick={() => setChannel(x.channel)}
              className={cn(
                "inline-flex min-h-11 items-center gap-2 rounded-pill px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-green",
                channel === x.channel ? "bg-ink text-on-ink" : "text-ink-2 hover:bg-neutral-tint",
              )}
            >
              {CHANNEL_LABEL[x.channel]}
              {!drafts[x.channel]!.enabled && <span className="text-xs font-normal">(off)</span>}
            </button>
          ))}
        </div>
        <div role="tabpanel" aria-label={CHANNEL_LABEL[channel]} className="flex flex-col gap-3">
          <label className="inline-flex min-h-11 items-center gap-2 text-[15px] font-semibold text-ink">
            <Switch
              checked={t.enabled}
              disabled={!canManage}
              onCheckedChange={(on) => set({ enabled: on })}
              aria-label={`Send ${CHANNEL_LABEL[channel]} for this event`}
            />{" "}
            Send by {CHANNEL_LABEL[channel].toLowerCase()}
          </label>
          {channel !== "SMS" && (
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
              {channel === "EMAIL" ? "Subject" : "Title"}
              <input
                ref={subject}
                value={t.subject}
                onFocus={() => (lastFocus.current = "subject")}
                onChange={(e) => set({ subject: e.target.value })}
                maxLength={200}
                disabled={!canManage}
                className={sel}
              />
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Message
            {channel === "EMAIL"
              ? " (blank line = new paragraph; the button and footer are added for you)"
              : ""}
            <textarea
              ref={body}
              value={t.body}
              onFocus={() => (lastFocus.current = "body")}
              onChange={(e) => set({ body: e.target.value })}
              rows={channel === "EMAIL" ? 10 : 4}
              maxLength={5000}
              disabled={!canManage}
              className={`${sel} py-2 font-mono text-sm`}
            />
          </label>
          <div className="flex flex-col gap-1">
            <span id="vars-h" className="text-sm font-semibold text-ink-2">
              Insert a variable
            </span>
            <ul aria-labelledby="vars-h" className="flex flex-wrap gap-1.5">
              {variables.map((v) => (
                <li key={v}>
                  <button
                    type="button"
                    disabled={!canManage}
                    onClick={() => insert(v)}
                    className="min-h-9 rounded-pill border border-line-strong bg-admin-ground px-2.5 font-mono text-xs text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-green"
                  >{`{{${v}}}`}</button>
                </li>
              ))}
            </ul>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={pending}
                onClick={() =>
                  run(() =>
                    saveTemplateAction({
                      event,
                      channel,
                      subject: t.subject,
                      body: t.body,
                      enabled: t.enabled,
                    }),
                  )
                }
              >
                {pending ? "Saving…" : "Save"}
              </Button>
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() => run(() => sendTestAction(event, channel, t.subject, t.body))}
              >
                <Send aria-hidden /> Send test to me
              </Button>
              <Button
                variant="ghost"
                disabled={pending}
                onClick={() =>
                  run(
                    () => resetTemplateAction(event, channel),
                    () => window.location.reload(),
                  )
                }
              >
                <RotateCcw aria-hidden /> Reset to default
              </Button>
            </div>
          )}
        </div>
      </section>
      <section
        aria-labelledby="pv-h"
        className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
      >
        <h2 id="pv-h" className="font-display text-lg font-bold text-ink">
          Preview with sample data
        </h2>
        {!preview ? (
          <p className="text-ink-2">Rendering…</p>
        ) : channel === "EMAIL" && preview.html ? (
          <>
            <p className="text-[15px]">
              <span className="font-semibold">Subject:</span>{" "}
              <span data-testid="preview-subject">{preview.subject}</span>
            </p>
            <iframe
              title="Email preview"
              srcDoc={preview.html}
              sandbox=""
              className="h-[520px] w-full rounded-xl border border-line bg-surface"
            />
          </>
        ) : (
          <div className="flex flex-col gap-2">
            {channel === "PUSH" && (
              <p className="font-semibold" data-testid="preview-subject">
                {preview.subject}
              </p>
            )}
            <p
              data-testid="preview-text"
              className="max-w-sm rounded-2xl bg-neutral-tint px-4 py-3 text-[15px] whitespace-pre-wrap text-ink"
            >
              {preview.text}
            </p>
            {channel === "SMS" && (
              <p className="text-sm text-ink-muted">
                {preview.text.length} characters · {preview.segments} SMS segment
                {preview.segments === 1 ? "" : "s"}
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
