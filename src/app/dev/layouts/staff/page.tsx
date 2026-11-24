import { Clock, MapPin, Navigation, PawPrint } from "lucide-react";

import { StaffLayout } from "@/components/staff/staff-layout";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusChip } from "@/components/ui/status-chip";
import type { JOB_STATUSES } from "@/lib/status";

const jobs: {
  window: string;
  client: string;
  address: string;
  service: string;
  status: keyof typeof JOB_STATUSES;
  pets?: boolean;
}[] = [
  {
    window: "9:00–11:00",
    client: "Priya Shah",
    address: "24 Lasalle Blvd, Sudbury",
    service: "Regular clean · 2 bed, 1 bath",
    status: "in_progress",
    pets: true,
  },
  {
    window: "12:00–14:00",
    client: "Liam Chen",
    address: "88 Municipal Rd, Hanmer",
    service: "Deep clean · 3 bed, 2 bath",
    status: "scheduled",
  },
  {
    window: "15:00–17:00",
    client: "Okafor Dental",
    address: "1400 Kingsway, Sudbury",
    service: "Office clean · 2,400 sq ft",
    status: "scheduled",
  },
];

export default function StaffPreview() {
  return (
    <StaffLayout title="Today" unread={2} activePath="/staff">
      <div className="flex flex-col gap-5">
        <div>
          <p className="text-sm text-ink-muted">Wednesday, November 11</p>
          <p className="font-display text-2xl font-bold">3 jobs · about 7 hrs</p>
        </div>
        <ol className="flex flex-col gap-4">
          {jobs.map((j, i) => (
            <li key={j.window}>
              <Card padding="none" className="gap-0 overflow-hidden">
                <div className="flex items-center justify-between gap-3 px-4 pt-4">
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <span className="grid size-7 place-items-center rounded-full bg-ink text-xs text-on-ink">
                      <span className="sr-only">Stop </span>
                      {i + 1}
                    </span>
                    <Clock aria-hidden className="size-4 text-ink-muted" /> {j.window}
                  </span>
                  <StatusChip kind="job" status={j.status} />
                </div>
                <div className="flex flex-col gap-1 px-4 py-3">
                  <p className="text-lg font-semibold">{j.client}</p>
                  <p className="flex items-center gap-1.5 text-[15px] text-ink-2">
                    <MapPin aria-hidden className="size-4 shrink-0" /> {j.address}
                  </p>
                  <p className="text-sm text-ink-muted">{j.service}</p>
                  {j.pets && (
                    <p className="mt-1 flex w-fit items-center gap-1.5 rounded-pill bg-sun-tint px-2.5 py-1 text-xs font-semibold text-sun-ink">
                      <PawPrint aria-hidden className="size-3.5" /> Friendly dog
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 border-t border-line p-3">
                  <Button variant="secondary" size="sm">
                    <Navigation /> Directions
                  </Button>
                  <Button size="sm">
                    {j.status === "in_progress" ? "Checklist" : "On my way"}
                  </Button>
                </div>
              </Card>
            </li>
          ))}
        </ol>
      </div>
    </StaffLayout>
  );
}
