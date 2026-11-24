import type { Metadata } from "next";
import { Suspense } from "react";

import { BookingWizard } from "@/components/booking/booking-wizard";
import { getBookingCatalog } from "@/server/services/content/booking-catalog";

export const metadata: Metadata = {
  title: "Book a clean",
  description:
    "Get an instant price and book a home cleaning in Sudbury and surrounding communities.",
  robots: { index: false, follow: true },
  alternates: { canonical: "/book" },
};

export const revalidate = 3600;

/** Static shell + catalog; the wizard reads its state from the URL on the client. */
export default async function BookPage() {
  const catalog = await getBookingCatalog();
  return (
    <Suspense
      fallback={<div className="container-marketing min-h-[60vh] pt-10" aria-busy="true" />}
    >
      <BookingWizard catalog={catalog} />
    </Suspense>
  );
}
