"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export function SignInButton({ returnTo, configured }: { returnTo: string; configured: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!configured)
    return (
      <div className="space-y-2">
        <button
          type="button"
          className="btn btn-secondary w-full"
          disabled
          aria-describedby="not-configured"
        >
          Sign in with Google
        </button>
        <p id="not-configured" role="status" className="text-sm text-warn">
          Google sign-in isn&apos;t configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (see
          the README) and restart. Browsing jobs still works without signing in.
        </p>
      </div>
    );

  return (
    <div className="space-y-2">
      <button
        type="button"
        className="btn btn-primary w-full"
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
        {busy ? "Redirecting to Google…" : "Sign in with Google"}
      </button>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
