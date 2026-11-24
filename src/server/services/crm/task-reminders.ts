/** Worker: follow-up task reminders (in-app bell + email to the assignee). Once-only, re-checked at send time. */
import { db } from "@/server/db";
import { sendEmail } from "@/server/integrations/email";
import { notifyUser } from "@/server/services/notifications";

const when = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);

export async function sendTaskReminder(data: {
  taskId: string;
  remindAt: string;
}): Promise<"sent" | "skipped"> {
  const task = await db.task.findUnique({
    where: { id: data.taskId },
    include: {
      assignee: { select: { id: true, email: true, status: true } },
      lead: { select: { id: true, firstName: true, lastName: true, companyName: true } },
    },
  });
  // Done, deleted, re-timed (a newer job carries the new time) or already reminded → nothing to do.
  if (
    !task ||
    task.status !== "OPEN" ||
    task.deletedAt ||
    task.reminderSentAt ||
    task.remindAt?.toISOString() !== data.remindAt ||
    !task.assignee ||
    task.assignee.status !== "ACTIVE"
  )
    return "skipped";
  const { count } = await db.task.updateMany({
    where: { id: task.id, reminderSentAt: null },
    data: { reminderSentAt: new Date() },
  });
  if (!count) return "skipped";
  const who = task.lead
    ? (task.lead.companyName ?? [task.lead.firstName, task.lead.lastName].filter(Boolean).join(" "))
    : null;
  const title = `Reminder: ${task.title}${who ? ` — ${who}` : ""}`;
  const due = task.dueAt ? `Due ${when(task.dueAt)}` : "No due date";
  await notifyUser(task.assignee.id, {
    title,
    body: due,
    entity: task.lead ? { type: "Lead", id: task.lead.id } : undefined,
  });
  await sendEmail({
    to: task.assignee.email,
    subject: title,
    text: `${title}\n${due}${task.notes ? `\n\n${task.notes}` : ""}`,
    html: `<p style="font-family:Arial,sans-serif;font-size:15px"><strong>${title.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`)}</strong><br>${due}</p>`,
    tag: "task-reminder",
  });
  return "sent";
}
