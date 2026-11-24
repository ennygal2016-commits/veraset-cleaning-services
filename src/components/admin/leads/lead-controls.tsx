"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { assignOwnerAction, completeTaskAction } from "@/server/actions/crm";

import { nativeSelectClass } from "./native-select";

export function OwnerSelect({
  leadId,
  ownerId,
  owners,
  disabled,
}: {
  leadId: string;
  ownerId: string | null;
  owners: { id: string; name: string | null }[];
  disabled?: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = React.useState(ownerId ?? "");
  const [pending, start] = React.useTransition();
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
      Owner
      <select
        className={nativeSelectClass}
        value={value}
        disabled={disabled || pending}
        onChange={(e) => {
          const next = e.target.value;
          const prev = value;
          setValue(next);
          start(async () => {
            const r = await assignOwnerAction(leadId, next || null);
            if (!r.ok) {
              setValue(prev);
              toast.error("error" in r ? r.error : "Couldn't assign the lead.");
              return;
            }
            toast.success(
              next
                ? `Assigned to ${owners.find((o) => o.id === next)?.name ?? "owner"}`
                : "Owner removed",
            );
            router.refresh();
          });
        }}
      >
        <option value="">Unassigned</option>
        {owners.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name ?? "Unnamed"}
          </option>
        ))}
      </select>
    </label>
  );
}

export function TaskCheckbox({
  task,
  disabled,
}: {
  task: {
    id: string;
    title: string;
    done: boolean;
    due: string | null;
    overdue: boolean;
    assignee: string | null;
    reminder: string | null;
  };
  disabled?: boolean;
}) {
  const router = useRouter();
  const [done, setDone] = React.useState(task.done);
  const [pending, start] = React.useTransition();
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg px-1 py-2 hover:bg-admin-ground">
      <input
        type="checkbox"
        className="mt-1 size-5 accent-green"
        checked={done}
        disabled={disabled || pending}
        onChange={(e) => {
          const next = e.target.checked;
          setDone(next);
          start(async () => {
            const r = await completeTaskAction(task.id, next);
            if (!r.ok) {
              setDone(!next);
              toast.error("error" in r ? r.error : "Couldn't update the task.");
            } else router.refresh();
          });
        }}
      />
      <span className="flex flex-col">
        <span className={cn("text-[15px] text-ink", done && "text-ink-muted line-through")}>
          {task.title}
        </span>
        <span
          className={cn(
            "text-xs",
            task.overdue && !done ? "font-semibold text-coral" : "text-ink-muted",
          )}
        >
          {task.due ? `Due ${task.due}` : "No due date"}
          {task.overdue && !done ? " · overdue" : ""}
          {task.assignee ? ` · ${task.assignee}` : ""}
          {task.reminder && !done ? ` · reminder ${task.reminder}` : ""}
        </span>
      </span>
    </label>
  );
}
