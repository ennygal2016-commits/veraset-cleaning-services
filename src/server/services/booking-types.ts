import type { z } from "zod";

import type { bookingDetailsSchema } from "@/lib/validation/booking";

export type BookingDetailsParsed = z.output<typeof bookingDetailsSchema>;

export type ReserveResult =
  | {
      ok: true;
      jobId: string;
      jobNumber: number;
      /** "pay": confirm the SetupIntent with Stripe; "confirmed": nothing left to do (no card / replay). */
      next: "pay" | "confirmed";
      clientSecret: string | null;
    }
  | { ok: false; code: string; error: string; fieldErrors?: Record<string, string> };

export type FinalizeResult =
  { ok: true; status: "CONFIRMED"; jobId: string } | { ok: false; status: string; error: string };
