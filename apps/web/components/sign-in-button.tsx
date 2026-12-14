"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export function SignInButton({ returnTo, configured }: { returnTo: string; configured: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!configured) return null;

  return (
    <div className="space-y-2">
      <button
        type="button"
        className="btn btn-secondary w-full"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await authClient.signIn.social({
            provider: "google",
            callbackURL: returnTo,
            errorCallbackURL: `/sign-in?returnTo=${encodeURIComponent(returnTo)}`,
          });
          if (res?.error) {
            setBusy(false);
            setError(res.error.message ?? "Could not start Google sign-in.");
          }
        }}
      >
        {busy ? "Redirecting to Google…" : "Continue with Google"}
      </button>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
