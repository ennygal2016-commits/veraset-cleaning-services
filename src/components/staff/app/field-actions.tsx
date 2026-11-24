"use client";

import * as React from "react";
import { Car, LogIn, LogOut } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { metresBetween } from "@/lib/geo";
import { missingPhotos, type AppJob } from "@/lib/staff-offline/apply";

import { useStaffApp } from "./provider";

/** Current position, or null if declined/unavailable. */
export function position(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  });
}

const textareaCls =
  "min-h-24 w-full rounded-input border border-line-strong bg-surface px-3 py-2 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-green";

export function OnMyWayButton({ job, className }: { job: AppJob; className?: string }) {
  const { enqueue } = useStaffApp();
  const [open, setOpen] = React.useState(false);
  const [eta, setEta] = React.useState(20);
  if (job.status !== "SCHEDULED") return null;
  return (
    <>
      <Button size="lg" className={className} onClick={() => setOpen(true)}>
        <Car aria-hidden /> I’m on my way
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>On your way to {job.client}?</DialogTitle>
            <DialogDescription>
              We’ll text the client your arrival time from the Brightnest number. Access details
              unlock once you’re on your way.
            </DialogDescription>
          </DialogHeader>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-ink-2">Arriving in about</legend>
            <div className="grid grid-cols-3 gap-2">
              {[10, 15, 20, 30, 45, 60].map((m) => (
                <label
                  key={m}
                  className="flex min-h-11 cursor-pointer items-center justify-center rounded-input border border-line-strong text-[15px] font-semibold has-[:checked]:border-green has-[:checked]:bg-green-tint has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-green"
                >
                  <input
                    type="radio"
                    name="eta"
                    value={m}
                    checked={eta === m}
                    onChange={() => setEta(m)}
                    className="sr-only"
                  />
                  {m} min
                </label>
              ))}
            </div>
          </fieldset>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={async () => {
                await enqueue("onmyway", job.id, { etaMinutes: eta });
                setOpen(false);
                toast.success(
                  navigator.onLine
                    ? "The client has been told you're on the way"
                    : "Saved — the client will be told when you're back online",
                );
              }}
            >
              Send ETA
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function CheckInButton({ job, radius }: { job: AppJob; radius: number }) {
  const { enqueue } = useStaffApp();
  const [busy, setBusy] = React.useState(false);
  const [ask, setAsk] = React.useState<{
    gps: { lat: number; lng: number } | null;
    distance: number | null;
  } | null>(null);
  const [reason, setReason] = React.useState("");
  if (job.checkedIn || !["SCHEDULED", "EN_ROUTE", "IN_PROGRESS"].includes(job.status)) return null;

  const submit = async (gps: { lat: number; lng: number } | null, why?: string) => {
    await enqueue("checkin", job.id, { gps, ...(why ? { reason: why } : {}) });
    setAsk(null);
    toast.success("Checked in");
  };
  return (
    <>
      <Button
        size="lg"
        className="w-full"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const gps = await position();
          setBusy(false);
          const distance =
            gps && job.lat != null && job.lng != null
              ? metresBetween(gps, { lat: job.lat, lng: job.lng })
              : null;
          if (distance == null || distance > radius) return setAsk({ gps, distance });
          await submit(gps);
        }}
      >
        <LogIn aria-hidden /> {busy ? "Getting your location…" : "Check in"}
      </Button>
      <Dialog open={Boolean(ask)} onOpenChange={(o) => !o && setAsk(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {ask?.distance == null
                ? "We couldn’t get your location"
                : `You’re ${ask.distance} m from the address`}
            </DialogTitle>
            <DialogDescription>
              Check-ins more than {radius} m away are flagged for the office. Tell them why and you
              can check in anyway.
            </DialogDescription>
          </DialogHeader>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink-2">
            Reason
            <textarea
              className={textareaCls}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Parked down the street, GPS is off indoors"
              maxLength={300}
            />
          </label>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAsk(null)}>
              Cancel
            </Button>
            <Button
              disabled={reason.trim().length < 3}
              onClick={() => ask && void submit(ask.gps, reason.trim())}
            >
              Check in anyway
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function CheckOutButton({ job }: { job: AppJob }) {
  const { enqueue } = useStaffApp();
  const [open, setOpen] = React.useState(false);
  const [breakMin, setBreakMin] = React.useState(0);
  const [km, setKm] = React.useState(0);
  const [skip, setSkip] = React.useState("");
  if (!job.checkedIn) return null;
  const missing = missingPhotos(job);
  const inputCls = "min-h-11 rounded-input border border-line-strong bg-surface px-3 text-[15px]";
  return (
    <>
      <Button size="lg" variant="sun" className="w-full" onClick={() => setOpen(true)}>
        <LogOut aria-hidden /> Check out
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Check out of {job.client}</DialogTitle>
            <DialogDescription>Your hours go to your timesheet for approval.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
              Break (min)
              <input
                type="number"
                min={0}
                max={240}
                inputMode="numeric"
                className={inputCls}
                value={breakMin}
                onChange={(e) => setBreakMin(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
              Driving (km)
              <input
                type="number"
                min={0}
                max={500}
                inputMode="numeric"
                className={inputCls}
                value={km}
                onChange={(e) => setKm(Number(e.target.value))}
              />
            </label>
          </div>
          {missing.length > 0 && (
            <div
              className="rounded-xl border border-coral/30 bg-coral-tint p-3 text-sm"
              role="alert"
            >
              <p className="font-semibold text-ink">Photos still needed</p>
              <ul className="mt-1 list-disc pl-5 text-ink-2">
                {missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
              <label className="mt-3 flex flex-col gap-1.5 font-semibold text-ink-2">
                Or tell the office why you’re skipping them
                <textarea
                  className={textareaCls}
                  value={skip}
                  onChange={(e) => setSkip(e.target.value)}
                  maxLength={300}
                  placeholder="e.g. Client asked for no photos"
                />
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Not yet
            </Button>
            <Button
              variant="sun"
              disabled={missing.length > 0 && skip.trim().length < 3}
              onClick={async () => {
                await enqueue("checkout", job.id, {
                  gps: await position(),
                  breakMinutes: breakMin,
                  mileageKm: km,
                  ...(missing.length ? { photoSkipReason: skip.trim() } : {}),
                });
                setOpen(false);
                toast.success("Checked out — nice work");
              }}
            >
              Check out
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
