import { redirect } from "next/navigation";

/** Notification / search links land on the list with the drawer open. */
export default async function InvoiceRedirect({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/admin/invoices?invoice=${encodeURIComponent((await params).id)}`);
}
