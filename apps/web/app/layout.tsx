import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { isSupporter, listSavedIndex, scopeFor } from "@ujc/core/services";
import { BrandMark } from "@/components/brand-mark";
import { NavLinks } from "@/components/client";
import { SavedJobsProvider } from "@/components/saved-jobs-context";
import { ThemeSwitch } from "@/components/theme-switch";
import { UserMenu } from "@/components/user-menu";
import { currentUser } from "@/lib/session";
import { PORTFOLIO_URL, SITE_DESCRIPTION, SITE_NAME, siteUrl } from "@/lib/site";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title: { default: SITE_NAME, template: `%s | ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    locale: "en_GB",
  },
  twitter: { card: "summary_large_image", title: SITE_NAME, description: SITE_DESCRIPTION },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  const user = await currentUser();
  const [saved, supporter] = user
    ? await Promise.all([listSavedIndex(user.id, scopeFor(user.role)), isSupporter(user.id)])
    : [[], false];
  return (
    <html lang="en-GB" data-theme={theme}>
      <body className="flex min-h-screen flex-col font-sans antialiased">
        <header className="sticky top-0 z-10 border-b border-line bg-surface/90 backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
            <Link href="/" className="flex items-center gap-2 font-semibold text-fg">
              <BrandMark size={28} className="shrink-0" />
              <span>
                <span className="hidden sm:inline">Personal </span>Job Tracker
              </span>
            </Link>
            <div className="flex flex-wrap items-center justify-end gap-3">
              <NavLinks admin={user?.role === "admin"} signedIn={Boolean(user)} />
              <ThemeSwitch key={theme} initial={theme} />
              <UserMenu
                user={
                  user && {
                    name: user.name,
                    email: user.email,
                    image: user.image,
                    role: user.role,
                    supporter,
                  }
                }
              />
            </div>
          </div>
        </header>
        <SavedJobsProvider signedIn={Boolean(user)} initial={saved}>
          <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
        </SavedJobsProvider>
        <footer className="border-t border-line bg-surface">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4 text-sm text-soft">
            <a
              href={PORTFOLIO_URL}
              target="_blank"
              rel="noopener"
              className="hover:text-fg hover:underline"
            >
              My portfolio<span className="sr-only"> (opens in a new tab)</span>
            </a>
            <Link href="/privacy" className="hover:text-fg hover:underline">
              Privacy
            </Link>
          </div>
        </footer>
      </body>
    </html>
  );
}
