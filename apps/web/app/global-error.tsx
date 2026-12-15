"use client";

import { ErrorPanel } from "@/components/error-panel";
import "./globals.css";

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en-GB" data-theme="system">
      <title>Something went wrong | Personal Job Tracker</title>
      <body className="min-h-screen font-sans antialiased">
        <main className="mx-auto max-w-5xl px-4 py-8">
          <ErrorPanel
            code="Error"
            title="Something went wrong"
            message="The page could not be loaded. Try again, or go back to the job list."
          >
            <button type="button" className="btn btn-primary" onClick={() => retry()}>
              Try again
            </button>
          </ErrorPanel>
        </main>
      </body>
    </html>
  );
}
