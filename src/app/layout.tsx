import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Inter } from "next/font/google";

import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
  weight: ["600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: { default: "Veraset Cleaning Services — Sudbury & Area", template: "%s | Veraset" },
  description: "Residential and commercial cleaning across Sudbury and surrounding communities.",
};

export const viewport: Viewport = { themeColor: "#0E7C66" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en-CA"
      suppressHydrationWarning
      className={`${inter.variable} ${bricolage.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
