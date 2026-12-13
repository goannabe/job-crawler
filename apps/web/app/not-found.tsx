import { ErrorPanel } from "@/components/error-panel";

export default function NotFound() {
  return (
    <ErrorPanel
      code="404"
      title="Page not found"
      message="That page does not exist, or the job has been removed."
    />
  );
}
