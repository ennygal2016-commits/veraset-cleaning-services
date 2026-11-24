"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ImagePlus } from "lucide-react";

import { NativeSelect } from "@/components/marketing/forms/controls";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createTicketAction, replyTicketAction } from "@/server/actions/portal-account";

type Option = readonly [string, string];

function PhotoInput({ id, hint, error }: { id: string; hint: string; error?: string }) {
  return (
    <FormField id={id} label="Photos (optional)" hint={hint} error={error}>
      <Input
        type="file"
        name="photos"
        accept="image/jpeg,image/png,image/webp,image/heic"
        multiple
        className="py-2.5"
      />
    </FormField>
  );
}

/** New ticket: complaint, re-clean, damage (photos encouraged), billing, lost item. */
export function NewTicketForm({
  types,
  jobs,
  defaultJob,
}: {
  types: readonly Option[];
  jobs: { id: string; label: string }[];
  defaultJob?: string;
}) {
  const router = useRouter();
  const ref = React.useRef<HTMLFormElement>(null);
  const [type, setType] = React.useState<string>(types[0]![0]);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [pending, start] = React.useTransition();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const fd = new FormData(ref.current!);
    start(async () => {
      const r = await createTicketAction(fd);
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {});
        return;
      }
      toast.success(`Request T-${r.number} sent. We'll reply soon.`);
      router.push(`/account/support/${r.ticketId}`);
    });
  };
  return (
    <form ref={ref} onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="type" label="What's it about?" error={errors.type}>
          <NativeSelect name="type" value={type} onChange={(e) => setType(e.target.value)}>
            {types.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="jobId" label="Related clean (optional)" error={errors.jobId}>
          <NativeSelect name="jobId" defaultValue={defaultJob ?? ""}>
            <option value="">Not about a specific clean</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.label}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </div>
      <FormField id="subject" label="Subject" error={errors.subject}>
        <Input name="subject" maxLength={120} required />
      </FormField>
      <FormField id="body" label="Details" error={errors.body}>
        <Textarea name="body" rows={6} maxLength={5000} required />
      </FormField>
      <PhotoInput
        id="photos"
        error={errors.photos}
        hint={
          type === "DAMAGE"
            ? "Please add photos of the damage — up to 5, 5 MB each."
            : "Up to 5 photos, 5 MB each."
        }
      />
      {type === "RECLEAN" && (
        <p className="rounded-option bg-sun-tint px-4 py-3 text-sun-ink">
          Re-cleans are free when requested within 24 hours of your clean.
        </p>
      )}
      <Button type="submit" size="lg" className="self-start" disabled={pending}>
        {pending ? "Sending…" : "Send request"}
      </Button>
    </form>
  );
}

export function TicketReply({ ticketId }: { ticketId: string }) {
  const router = useRouter();
  const ref = React.useRef<HTMLFormElement>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const fd = new FormData(ref.current!);
    start(async () => {
      const r = await replyTicketAction(ticketId, fd);
      if (!r.ok) return setError(r.error);
      ref.current?.reset();
      setError(null);
      router.refresh();
    });
  };
  return (
    <form ref={ref} onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <label htmlFor="reply" className="font-semibold text-ink">
        Reply
      </label>
      <Textarea id="reply" name="body" rows={4} maxLength={5000} required />
      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 self-start text-[15px] font-medium text-green">
        <ImagePlus aria-hidden className="size-5" /> Attach photos
        <input
          type="file"
          name="photos"
          accept="image/jpeg,image/png,image/webp,image/heic"
          multiple
          className="sr-only"
        />
      </label>
      {error && (
        <p role="alert" className="font-medium text-coral">
          {error}
        </p>
      )}
      <Button type="submit" className="self-start" disabled={pending}>
        {pending ? "Sending…" : "Send reply"}
      </Button>
    </form>
  );
}
