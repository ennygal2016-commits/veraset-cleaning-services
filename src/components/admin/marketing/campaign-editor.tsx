"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import type { SegmentRules } from "@/lib/marketing/segments";
import {
  launchCampaignAction,
  saveCampaignAction,
  saveSegmentAction,
  sendTestCampaignAction,
} from "@/server/actions/marketing-growth";

import { SegmentBuilder } from "./segment-builder";
import { inputClass, labelClass, primaryBtn, secondaryBtn, textareaClass } from "./ui";

export type CampaignValues = {
  id?: string;
  name: string;
  subject: string;
  preheader: string;
  body: string;
  ctaLabel: string;
  ctaUrl: string;
  channel: "EMAIL" | "MAILCHIMP" | "BREVO";
  segmentId: string;
  rules: SegmentRules;
  status: string;
};

/** Write → choose the audience → test → send now / schedule (or push to Mailchimp/Brevo). */
export function CampaignEditor({
  initial,
  cities,
  segments,
  providers,
  canSend,
}: {
  initial: CampaignValues;
  cities: { id: string; name: string }[];
  segments: { id: string; name: string; rules: SegmentRules }[];
  providers: { MAILCHIMP: boolean; BREVO: boolean };
  canSend: boolean;
}) {
  const router = useRouter();
  const [v, setV] = React.useState(initial);
  const [error, setError] = React.useState<string | null>(null);
  const [at, setAt] = React.useState("");
  const [pending, start] = React.useTransition();
  const bodyRef = React.useRef<HTMLTextAreaElement>(null);
  const locked = !["DRAFT", "SCHEDULED"].includes(v.status);
  const set = <K extends keyof CampaignValues>(k: K, val: CampaignValues[K]) =>
    setV((s) => ({ ...s, [k]: val }));

  const save = async (): Promise<string | null> => {
    const r = await saveCampaignAction({
      id: v.id,
      name: v.name,
      subject: v.subject,
      preheader: v.preheader,
      body: v.body,
      ctaLabel: v.ctaLabel,
      ctaUrl: v.ctaUrl,
      channel: v.channel,
      segmentId: v.segmentId,
      rules: v.rules,
    });
    if (!r.ok) {
      setError(r.error);
      return null;
    }
    setError(null);
    if (!v.id) set("id", r.id);
    return r.id;
  };
  const run = (fn: () => Promise<void>) => start(fn);
  const insertVar = () => {
    const el = bodyRef.current;
    if (!el) return;
    const token = "{{contact.firstName}}";
    const next = el.value.slice(0, el.selectionStart) + token + el.value.slice(el.selectionEnd);
    set("body", next);
    requestAnimationFrame(() => el.focus());
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
      <div className="flex flex-col gap-5">
        <fieldset
          disabled={locked}
          className="flex flex-col gap-4 rounded-card-admin border border-line bg-surface p-5"
        >
          <legend className="px-1 font-display text-lg font-bold text-ink">Email</legend>
          <label className={labelClass}>
            Campaign name (internal)
            <input
              className={inputClass}
              value={v.name}
              onChange={(e) => set("name", e.target.value)}
              maxLength={120}
            />
          </label>
          <label className={labelClass}>
            Subject line
            <input
              className={inputClass}
              value={v.subject}
              onChange={(e) => set("subject", e.target.value)}
              maxLength={150}
            />
          </label>
          <label className={labelClass}>
            Preview text (optional)
            <input
              className={inputClass}
              value={v.preheader}
              onChange={(e) => set("preheader", e.target.value)}
              maxLength={150}
            />
          </label>
          <label className={labelClass}>
            <span className="flex items-center justify-between">
              Message
              <button
                type="button"
                onClick={insertVar}
                className="rounded-pill border border-line-strong px-3 py-1 text-xs font-semibold text-ink hover:border-ink"
              >
                + First name
              </button>
            </span>
            <textarea
              ref={bodyRef}
              className={textareaClass}
              rows={10}
              value={v.body}
              onChange={(e) => set("body", e.target.value)}
              maxLength={20000}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              Button label (optional)
              <input
                className={inputClass}
                value={v.ctaLabel}
                onChange={(e) => set("ctaLabel", e.target.value)}
                maxLength={40}
              />
            </label>
            <label className={labelClass}>
              Button link
              <input
                className={inputClass}
                value={v.ctaUrl}
                onChange={(e) => set("ctaUrl", e.target.value)}
                placeholder="/book?promo=WELCOMEBACK"
              />
            </label>
          </div>
          <p className="text-sm text-ink-2">
            Every email adds your mailing address and a one-click unsubscribe link automatically
            (CASL).
          </p>
        </fieldset>
        <div className="flex flex-wrap items-end gap-3">
          <label className={labelClass}>
            Start from a saved segment
            <select
              className={inputClass}
              value={v.segmentId}
              disabled={locked}
              onChange={(e) => {
                const s = segments.find((x) => x.id === e.target.value);
                setV((c) => ({ ...c, segmentId: e.target.value, rules: s ? s.rules : c.rules }));
              }}
            >
              <option value="">Custom audience</option>
              {segments.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {!locked && (
            <button
              type="button"
              className={secondaryBtn}
              onClick={() => {
                const name = window.prompt("Name this segment");
                if (name)
                  run(async () => {
                    const r = await saveSegmentAction({ name, rules: v.rules });
                    if (r.ok) {
                      toast.success("Segment saved");
                      router.refresh();
                    } else setError(r.error);
                  });
              }}
            >
              Save audience as segment
            </button>
          )}
        </div>
        <SegmentBuilder
          rules={v.rules}
          onChange={(r) => setV((s) => ({ ...s, rules: r, segmentId: "" }))}
          cities={cities}
          disabled={locked}
        />
      </div>
      <aside className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-5">
          <label className={labelClass}>
            Send with
            <select
              className={inputClass}
              value={v.channel}
              disabled={locked}
              onChange={(e) => set("channel", e.target.value as "EMAIL")}
            >
              <option value="EMAIL">Our email provider (sent from here)</option>
              <option value="MAILCHIMP" disabled={!providers.MAILCHIMP}>
                Mailchimp (sync audience){providers.MAILCHIMP ? "" : " — not connected"}
              </option>
              <option value="BREVO" disabled={!providers.BREVO}>
                Brevo (sync audience){providers.BREVO ? "" : " — not connected"}
              </option>
            </select>
          </label>
          {error && (
            <p role="alert" className="text-coral">
              {error}
            </p>
          )}
          {!locked && (
            <>
              <button
                type="button"
                className={secondaryBtn}
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const id = await save();
                    if (id) {
                      toast.success("Draft saved");
                      router.replace(`/admin/marketing/campaigns/${id}`);
                      router.refresh();
                    }
                  })
                }
              >
                Save draft
              </button>
              <button
                type="button"
                className={secondaryBtn}
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const id = await save();
                    if (!id) return;
                    const r = await sendTestCampaignAction(id);
                    if (r.ok) toast.success("Test sent to your email");
                    else setError(r.error);
                  })
                }
              >
                Send a test to me
              </button>
              {canSend && (
                <>
                  <button
                    type="button"
                    className={primaryBtn}
                    disabled={pending}
                    onClick={() => {
                      if (
                        !window.confirm(
                          v.channel === "EMAIL"
                            ? "Send this campaign now to everyone in the audience?"
                            : "Push this audience to the provider now?",
                        )
                      )
                        return;
                      run(async () => {
                        const id = await save();
                        if (!id) return;
                        const r = await launchCampaignAction(id);
                        if (!r.ok) return setError(r.error);
                        toast.success(
                          r.status === "SYNCED"
                            ? `${r.count} contacts synced`
                            : `Sending to ${r.count} people`,
                        );
                        router.replace(`/admin/marketing/campaigns/${id}`);
                        router.refresh();
                      });
                    }}
                  >
                    {v.channel === "EMAIL" ? "Send now" : "Sync audience now"}
                  </button>
                  {v.channel === "EMAIL" && (
                    <div className="flex flex-wrap items-end gap-2">
                      <label className={labelClass}>
                        Or schedule (your local time)
                        <input
                          type="datetime-local"
                          className={inputClass}
                          value={at}
                          onChange={(e) => setAt(e.target.value)}
                        />
                      </label>
                      <button
                        type="button"
                        className={secondaryBtn}
                        disabled={pending || !at}
                        onClick={() =>
                          run(async () => {
                            const id = await save();
                            if (!id) return;
                            const r = await launchCampaignAction(id, new Date(at).toISOString());
                            if (!r.ok) return setError(r.error);
                            toast.success("Scheduled");
                            router.replace(`/admin/marketing/campaigns/${id}`);
                            router.refresh();
                          })
                        }
                      >
                        Schedule
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
          {locked && (
            <p className="text-sm text-ink-2">
              This campaign has gone out and can&apos;t be edited. Duplicate it from the list to
              reuse it.
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
