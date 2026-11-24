"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bookmark, Trash2, Users } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteViewAction, saveViewAction } from "@/server/actions/clients";

type View = { id: string; name: string; query: string; shared: boolean; mine: boolean };

/** Saved views: one-click filter sets (mine + shared), save the current filters, delete my own. */
export function SavedViews({ views, currentQuery }: { views: View[]; currentQuery: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [shared, setShared] = React.useState(false);
  const [pending, start] = React.useTransition();
  return (
    <nav aria-label="Saved views" className="flex flex-wrap items-center gap-2">
      <Link
        href="/admin/clients"
        aria-current={!currentQuery ? "page" : undefined}
        className={cn(
          "inline-flex min-h-11 items-center rounded-pill border px-4 text-sm font-semibold",
          !currentQuery
            ? "border-ink bg-ink text-on-ink"
            : "border-line-strong bg-surface text-ink hover:border-ink",
        )}
      >
        All clients
      </Link>
      {views.map((v) => (
        <span key={v.id} className="inline-flex items-center">
          <Link
            href={`/admin/clients?${v.query}`}
            aria-current={v.query === currentQuery ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-l-pill border px-4 text-sm font-semibold",
              !v.mine && "rounded-r-pill",
              v.query === currentQuery
                ? "border-ink bg-ink text-on-ink"
                : "border-line-strong bg-surface text-ink hover:border-ink",
            )}
          >
            {v.shared && <Users aria-label="Shared" className="size-3.5" />} {v.name}
          </Link>
          {v.mine && (
            <button
              type="button"
              aria-label={`Delete view ${v.name}`}
              className="inline-grid min-h-11 w-10 place-items-center rounded-r-pill border border-l-0 border-line-strong bg-surface text-ink-muted hover:text-coral focus-visible:outline-2 focus-visible:outline-green"
              onClick={() =>
                start(async () => {
                  const r = await deleteViewAction(v.id);
                  if (!r.ok) return void toast.error(r.error);
                  toast.success(`Deleted “${v.name}”`);
                  router.refresh();
                })
              }
            >
              <Trash2 aria-hidden className="size-4" />
            </button>
          )}
        </span>
      ))}
      {currentQuery && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm" variant="ghost">
              <Bookmark aria-hidden /> Save view
            </Button>
          </DialogTrigger>
          <DialogContent>
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                start(async () => {
                  const r = await saveViewAction({ name, query: currentQuery, shared });
                  if (!r.ok) return void toast.error(r.error);
                  toast.success(`Saved “${name}”`);
                  setOpen(false);
                  setName("");
                  router.refresh();
                });
              }}
            >
              <DialogHeader>
                <DialogTitle>Save this view</DialogTitle>
                <DialogDescription>Keeps the current filters one click away.</DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-2">
                <Label htmlFor="view-name">Name</Label>
                <Input
                  id="view-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Commercial with balance"
                  maxLength={60}
                />
              </div>
              <label className="flex min-h-11 items-center gap-2 text-[15px]">
                <input
                  type="checkbox"
                  className="size-5 accent-green"
                  checked={shared}
                  onChange={(e) => setShared(e.target.checked)}
                />{" "}
                Share with the team
              </label>
              <DialogFooter>
                <Button type="submit" disabled={pending || !name.trim()}>
                  Save view
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </nav>
  );
}
