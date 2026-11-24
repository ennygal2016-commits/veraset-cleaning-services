import { Megaphone } from "lucide-react";

import { MessageComposer } from "@/components/staff/app/message-composer";
import { cn } from "@/lib/utils";
import { sendToOfficeAction } from "@/server/actions/staff-app";
import { requirePermission } from "@/server/auth/current-user";
import { myThread } from "@/server/services/staff-app/messages";

export const metadata = { title: "Messages" };
const when = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);

/** Office chat thread + announcements. Client phone numbers never appear here. */
export default async function StaffMessages() {
  const user = await requirePermission("staffapp.access", { resource: "/staff/messages" });
  const data = await myThread(user.id);
  if (!data) return <p className="text-ink-2">No staff profile.</p>;
  return (
    <div className="flex flex-col gap-6">
      {data.announcements.length > 0 && (
        <section aria-labelledby="ann-h" className="flex flex-col gap-2">
          <h2
            id="ann-h"
            className="flex items-center gap-2 font-display text-lg font-bold text-ink"
          >
            <Megaphone aria-hidden className="size-5 text-green" /> Announcements
          </h2>
          {data.announcements.map((a) => (
            <article
              key={a.id}
              className={cn(
                "rounded-card border p-4",
                a.pinned ? "border-sun/40 bg-sun-tint" : "border-line bg-surface",
              )}
            >
              <h3 className="font-semibold text-ink">{a.title}</h3>
              <p className="text-xs text-ink-muted">{when(a.publishedAt)}</p>
              <p className="mt-1 text-[15px] whitespace-pre-line text-ink-2">{a.body}</p>
            </article>
          ))}
        </section>
      )}
      <section aria-labelledby="chat-h" className="flex flex-col gap-3">
        <h2 id="chat-h" className="font-display text-lg font-bold text-ink">
          Office
        </h2>
        <ol className="flex flex-col gap-2" aria-label="Messages with the office">
          {data.messages.map((m) => (
            <li
              key={m.id}
              className={cn(
                "max-w-[85%] rounded-2xl px-4 py-2.5",
                m.fromOffice
                  ? "self-start border border-line bg-surface"
                  : "self-end bg-green text-on-ink",
              )}
            >
              <p className="sr-only">{m.fromOffice ? "Office" : "You"}:</p>
              <p className="text-[15px] whitespace-pre-line">{m.body}</p>
              <p
                className={cn(
                  "mt-0.5 text-[11px]",
                  m.fromOffice ? "text-ink-muted" : "text-on-ink",
                )}
              >
                {when(m.createdAt)}
              </p>
            </li>
          ))}
          {!data.messages.length && (
            <li className="text-[15px] text-ink-muted">
              No messages yet. Questions about your schedule or pay? Ask here.
            </li>
          )}
        </ol>
        <MessageComposer send={sendToOfficeAction} />
        <p className="text-xs text-ink-muted">
          To reach a client, use Call or Text on the visit screen — it goes through the Brightnest
          number.
        </p>
      </section>
    </div>
  );
}
