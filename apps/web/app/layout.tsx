import type { Metadata } from "next";
import Link from "next/link";
import { NavLinks } from "@/components/client";
import "./globals.css";

export const metadata: Metadata = {
  title: "UK Job Crawler",
  description: "UK jobs from free, crawl-friendly sources — normalised and de-duplicated.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body className="min-h-screen font-sans antialiased">
        <header className="sticky top-0 z-10 border-b border-gray-200 bg-white/90 backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
            <Link href="/" className="flex items-center gap-2 font-semibold text-gray-900">
              <span className="grid size-7 place-items-center rounded-md bg-brand-600 text-xs font-bold text-white">
                UK
              </span>
              Job Crawler
            </Link>
            <NavLinks />
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
      </body>
    </html>
  );
}
