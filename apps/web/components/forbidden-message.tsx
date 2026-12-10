import Link from "next/link";

export function ForbiddenMessage() {
  return (
    <div className="card mx-auto max-w-md space-y-3 p-8 text-center">
      <h1 className="text-xl font-semibold text-gray-900">403 · Admins only</h1>
      <p className="text-sm text-gray-600">
        Your account is signed in, but it does not have the admin role needed for this page.
      </p>
      <Link href="/" className="btn btn-secondary inline-flex">
        Back to jobs
      </Link>
    </div>
  );
}
