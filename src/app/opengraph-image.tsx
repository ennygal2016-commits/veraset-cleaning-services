import { OG_SIZE, ogCard } from "@/lib/og";

export const alt = "Brightnest — house and office cleaning in Sudbury and surrounding communities";
export const size = OG_SIZE;
export const contentType = "image/png";

export default function OpenGraphImage() {
  return ogCard({ eyebrow: "Sudbury & Area", title: "A spotless space, booked in a minute." });
}
