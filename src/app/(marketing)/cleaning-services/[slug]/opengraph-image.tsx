import { OG_SIZE, ogCard } from "@/lib/og";
import { getServiceDetail, listServices } from "@/server/services/content/catalog";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Brightnest cleaning service";
export const revalidate = 3600;

export async function generateStaticParams() {
  return (await listServices()).map((s) => ({ slug: s.slug }));
}

export default async function ServiceOgImage({ params }: { params: Promise<{ slug: string }> }) {
  const service = await getServiceDetail((await params).slug);
  return ogCard({
    eyebrow: service?.eyebrow ?? "Cleaning services",
    title: service?.heroTitle ?? "Cleaning in Sudbury & Area",
  });
}
