"use client";

import { ErrorPanel } from "@/components/error-panel";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <ErrorPanel
      code="Error"
      title="Something went wrong"
      message="The page could not be loaded. Try again, or go back to the job list."
    >
      <button type="button" className="btn btn-primary" onClick={() => retry()}>
        Try again
      </button>
    </ErrorPanel>
  );
}
