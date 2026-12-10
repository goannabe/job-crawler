import { redirect } from "next/navigation";
import { isGoogleConfigured } from "@ujc/core/auth";
import { SignInButton } from "@/components/sign-in-button";
import { currentUser } from "@/lib/session";
import { safeReturnTo } from "@/lib/route-access";

export const dynamic = "force-dynamic";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.returnTo) ? sp.returnTo[0] : sp.returnTo;
  const returnTo = safeReturnTo(raw);
  if (await currentUser()) redirect(returnTo);

  return (
    <div className="card mx-auto max-w-md space-y-5 p-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-gray-900">Sign in</h1>
        <p className="mt-1 text-sm text-gray-600">
          Sign in with Google to save jobs and track your applications. It is free, and we only
          store your name, email and profile picture.
        </p>
      </div>
      <SignInButton returnTo={returnTo} configured={isGoogleConfigured()} />
    </div>
  );
}
