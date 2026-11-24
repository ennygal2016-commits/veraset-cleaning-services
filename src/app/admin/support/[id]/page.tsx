import { redirect } from "next/navigation";

/** Notification, dashboard and job-page links open the ticket in the inbox. */
export default async function TicketRedirect({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/admin/support?view=all&ticket=${encodeURIComponent((await params).id)}`);
}
