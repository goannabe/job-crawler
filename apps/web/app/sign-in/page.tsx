import Link from "next/link";
import { redirect } from "next/navigation";
import { isGoogleConfigured } from "@ujc/core/auth";
import { SignInButton } from "@/components/sign-in-button";
import { currentUser } from "@/lib/session";
import { safeReturnTo } from "@/lib/route-access";
import { PORTFOLIO_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string | string[]; error?: string | string[] }>;
}) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.returnTo) ? sp.returnTo[0] : sp.returnTo;
  const returnTo = safeReturnTo(raw);
  const failed = Boolean(sp.error);
  if (await currentUser()) redirect(returnTo);

  return (
    <div className="card mx-auto max-w-md space-y-5 p-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-fg">Sign in</h1>
        <p className="mt-1 text-sm text-soft">
          Sign in with Google to save jobs and track your applications. It is free, and we only
          store your name, email and profile picture.
        </p>
      </div>
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200">
        Sign-in is limited to invited test accounts for now. To ask for access, get in touch through{" "}
        <a href={PORTFOLIO_URL} target="_blank" rel="noopener" className="font-medium underline">
          my portfolio<span className="sr-only"> (opens in a new tab)</span>
        </a>
        . Browsing and searching jobs works without signing in.
      </div>
      {failed && (
        <p role="alert" className="text-sm text-danger">
          Google sign-in did not finish. It may have been cancelled, or this account has not been
          invited yet. You can try again.
        </p>
      )}
      <SignInButton returnTo={returnTo} configured={isGoogleConfigured()} />
      <p className="text-xs text-muted">
        See the{" "}
        <Link href="/privacy" className="underline">
          privacy page
        </Link>{" "}
        for what is stored.
      </p>
    </div>
  );
}
