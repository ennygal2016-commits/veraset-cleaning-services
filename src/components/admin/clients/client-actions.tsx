"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarPlus,
  FileDown,
  FileText,
  GitMerge,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  ShieldOff,
} from "lucide-react";
import { toast } from "sonner";

import { NEW_BOOKING_EVENT } from "@/lib/admin-events";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { sendSmsAction } from "@/server/actions/clients";

import { AnonymiseDialog } from "./anonymise-dialog";
import { ClientForm, type ClientFormValues } from "./client-form";
import { MergeDialog } from "./merge-dialog";

type Props = {
  client: { id: string; name: string; phone: string | null; anonymised: boolean };
  form: ClientFormValues;
  can: { edit: boolean; book: boolean; invoice: boolean };
  privacyRequests: { id: string; number: number; type: string }[];
};

/** Profile actions: Send SMS, Create invoice, + Book job, and a menu for edit / merge / export / anonymise. */
export function ClientActions({ client, form, can, privacyRequests }: Props) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<null | "sms" | "edit" | "merge" | "anonymise">(null);
  const [sms, setSms] = React.useState("");
  const [pending, start] = React.useTransition();
  if (client.anonymised) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {can.edit && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setDialog("sms")}
          disabled={!client.phone}
        >
          <MessageSquare aria-hidden /> Send SMS
        </Button>
      )}
      {can.invoice && (
        <Button size="sm" variant="secondary" asChild>
          <Link href={`/admin/invoices/new?client=${client.id}`}>
            <FileText aria-hidden /> Create invoice
          </Link>
        </Button>
      )}
      {can.book && (
        <Button
          size="sm"
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent(NEW_BOOKING_EVENT, { detail: { clientId: client.id } }),
            )
          }
        >
          <CalendarPlus aria-hidden /> Book job
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="secondary" aria-label="More client actions">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {can.edit && (
            <DropdownMenuItem onSelect={() => setDialog("edit")}>
              <Pencil aria-hidden /> Edit details
            </DropdownMenuItem>
          )}
          {can.edit && (
            <DropdownMenuItem onSelect={() => setDialog("merge")}>
              <GitMerge aria-hidden /> Merge a duplicate
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <a href={`/admin/clients/${client.id}/export?format=json`}>
              <FileDown aria-hidden /> Export data (JSON)
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href={`/admin/clients/${client.id}/export?format=pdf`}>
              <FileDown aria-hidden /> Export data (PDF)
            </a>
          </DropdownMenuItem>
          {can.edit && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-coral" onSelect={() => setDialog("anonymise")}>
                <ShieldOff aria-hidden /> Anonymise (deletion request)
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialog === "sms"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const r = await sendSmsAction(client.id, sms);
                if (!r.ok) return void toast.error(r.error);
                toast.success("Text sent");
                setSms("");
                setDialog(null);
                router.refresh();
              });
            }}
          >
            <DialogHeader>
              <DialogTitle>Text {client.name}</DialogTitle>
              <DialogDescription>
                Sent to {client.phone}. It appears in the activity feed.
              </DialogDescription>
            </DialogHeader>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
              Message
              <Textarea
                rows={4}
                value={sms}
                onChange={(e) => setSms(e.target.value)}
                maxLength={480}
              />
              <span className="text-xs font-normal text-ink-muted">{sms.length} / 480</span>
            </label>
            <DialogFooter>
              <Button type="submit" disabled={pending || sms.trim().length < 2}>
                {pending ? "Sending…" : "Send text"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "edit"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit {client.name}</DialogTitle>
            <DialogDescription>Changes are recorded in the audit log.</DialogDescription>
          </DialogHeader>
          <ClientForm clientId={client.id} initial={form} onDone={() => setDialog(null)} />
        </DialogContent>
      </Dialog>

      <MergeDialog
        open={dialog === "merge"}
        onOpenChange={(o) => setDialog(o ? "merge" : null)}
        client={client}
      />
      <AnonymiseDialog
        open={dialog === "anonymise"}
        onOpenChange={(o) => setDialog(o ? "anonymise" : null)}
        client={client}
        privacyRequests={privacyRequests}
      />
    </div>
  );
}
