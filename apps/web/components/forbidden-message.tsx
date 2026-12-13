import { ErrorPanel } from "@/components/error-panel";

export function ForbiddenMessage() {
  return (
    <ErrorPanel
      code="403"
      title="Admins only"
      message="Your account is signed in, but it does not have the admin role needed for this page."
    />
  );
}
