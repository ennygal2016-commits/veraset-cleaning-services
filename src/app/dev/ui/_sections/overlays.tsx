"use client";

import { CalendarClock, Copy, Info, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { Demo, Section } from "./section";

export function OverlaysDemo() {
  return (
    <Section id="overlays" title="Overlays & navigation">
      <Demo title="Dialog · Sheet · Dropdown · Tooltip">
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="secondary">Open dialog</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Reschedule this clean?</DialogTitle>
              <DialogDescription>
                Free changes up to 48 hours before. After that a fee may apply.
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2">
              <Label htmlFor="ui-dialog-date">New date</Label>
              <Input id="ui-dialog-date" type="date" />
            </div>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary">Keep current time</Button>
              </DialogClose>
              <DialogClose asChild>
                <Button
                  onClick={() =>
                    toast.success("Clean rescheduled", { description: "We'll text your team." })
                  }
                >
                  Reschedule
                </Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Sheet>
          <SheetTrigger asChild>
            <Button variant="secondary">Open sheet</Button>
          </SheetTrigger>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>Job details</SheetTitle>
              <SheetDescription>Regular clean · 24 Lasalle Blvd · Thu 9:00–11:00</SheetDescription>
            </SheetHeader>
            <div className="flex flex-col gap-3 px-6 text-[15px] text-ink-2">
              <p>Side panels hold record details and quick edits without leaving the list.</p>
            </div>
            <SheetFooter>
              <Button>Save changes</Button>
            </SheetFooter>
          </SheetContent>
        </Sheet>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="icon" aria-label="Job actions">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuLabel>Job #1042</DropdownMenuLabel>
            <DropdownMenuItem>
              <Pencil /> Edit
            </DropdownMenuItem>
            <DropdownMenuItem>
              <CalendarClock /> Reschedule
            </DropdownMenuItem>
            <DropdownMenuItem>
              <Copy /> Duplicate
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive">
              <Trash2 /> Cancel job
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="What is HST?">
              <Info />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Ontario HST is 13% and is added after discounts.</TooltipContent>
        </Tooltip>
      </Demo>

      <Demo title="Toast (sonner)">
        <Button
          variant="secondary"
          onClick={() =>
            toast.success("Booking confirmed", { description: "Thu, Nov 20 · 9:00–11:00 am" })
          }
        >
          Success
        </Button>
        <Button
          variant="secondary"
          onClick={() =>
            toast.error("Payment failed", { description: "Card ending 4242 was declined." })
          }
        >
          Error
        </Button>
        <Button
          variant="secondary"
          onClick={() =>
            toast.warning("Late check-in", { description: "Team B is 15 min behind." })
          }
        >
          Warning
        </Button>
        <Button
          variant="secondary"
          onClick={() =>
            toast("Invoice sent", {
              action: { label: "Undo", onClick: () => toast.info("Undone") },
            })
          }
        >
          With action
        </Button>
      </Demo>

      <div className="grid gap-8 lg:grid-cols-2">
        <Demo title="Tabs — pill" className="block">
          <Tabs defaultValue="upcoming">
            <TabsList>
              <TabsTrigger value="upcoming">Upcoming</TabsTrigger>
              <TabsTrigger value="past">Past</TabsTrigger>
              <TabsTrigger value="cancelled">Cancelled</TabsTrigger>
            </TabsList>
            <TabsContent value="upcoming" className="text-ink-2">
              3 upcoming cleans.
            </TabsContent>
            <TabsContent value="past" className="text-ink-2">
              24 past cleans.
            </TabsContent>
            <TabsContent value="cancelled" className="text-ink-2">
              1 cancelled clean.
            </TabsContent>
          </Tabs>
        </Demo>
        <Demo title="Tabs — line" className="block">
          <Tabs defaultValue="overview">
            <TabsList variant="line">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="properties">Properties</TabsTrigger>
              <TabsTrigger value="invoices">Invoices</TabsTrigger>
              <TabsTrigger value="notes">Notes</TabsTrigger>
            </TabsList>
            <TabsContent value="overview" className="text-ink-2">
              Client overview.
            </TabsContent>
            <TabsContent value="properties" className="text-ink-2">
              2 properties.
            </TabsContent>
            <TabsContent value="invoices" className="text-ink-2">
              No open invoices.
            </TabsContent>
            <TabsContent value="notes" className="text-ink-2">
              Prefers unscented products.
            </TabsContent>
          </Tabs>
        </Demo>
      </div>
    </Section>
  );
}
