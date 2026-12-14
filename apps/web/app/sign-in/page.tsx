import Link from "next/link";
import { redirect } from "next/navigation";
import { isGoogleConfigured } from "@ujc/core/auth";
import { EmailAuthForm } from "@/components/email-auth-form";
import { SignInButton } from "@/components/sign-in-button";
import { signInErrorNotice } from "@/lib/auth-form";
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
  const errorCode = Array.isArray(sp.error) ? sp.error[0] : sp.error;
  const notice = signInErrorNotice(errorCode || undefined);
  if (await currentUser()) redirect(returnTo);
  const google = isGoogleConfigured();

  return (
    <div className="card mx-auto max-w-md space-y-5 p-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-fg">Sign in</h1>
        <p className="mt-1 text-sm text-soft">
          Save jobs and track your applications. It is free. Browsing and searching jobs works
          without an account.
        </p>
      </div>
      {notice && (
        <p role="alert" className="text-sm text-danger">
          {notice}
        </p>
      )}
      <EmailAuthForm returnTo={returnTo} />
      {google && (
        <div className="space-y-3 border-t border-line pt-5">
          <p className="text-center text-sm text-soft">or continue with Google</p>
          <SignInButton returnTo={returnTo} configured />
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200">
            Google sign-in is limited to invited test accounts for now. To ask for access, get in
            touch through{" "}
            <a
              href={PORTFOLIO_URL}
              target="_blank"
              rel="noopener"
              className="font-medium underline"
            >
              my portfolio<span className="sr-only"> (opens in a new tab)</span>
            </a>
            . Email and password works for everyone.
          </div>
        </div>
      )}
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
