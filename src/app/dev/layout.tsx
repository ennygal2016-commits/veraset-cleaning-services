import { AppProviders } from "@/components/shell/app-providers";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "Dev", robots: { index: false, follow: false } };

/** Everything under /dev is a development-only tool. It 404s in production builds. */
export default function DevLayout({ children }: { children: React.ReactNode }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <AppProviders>{children}</AppProviders>;
}
