export type JobUrlKind =
  | { kind: "unsupported_site" }
  | { kind: "greenhouse"; board: string; jobId: string }
  | { kind: "lever"; site: string; jobId: string; instance: "global" | "eu" }
  | { kind: "generic" };

const GREENHOUSE_HOSTS = new Set(["boards.greenhouse.io", "job-boards.greenhouse.io"]);
const LEVER_HOSTS: Record<string, "global" | "eu"> = {
  "jobs.lever.co": "global",
  "jobs.eu.lever.co": "eu",
};
const UNSUPPORTED_HOST = /(^|\.)(linkedin\.com|lnkd\.in|indeed\.[a-z]{2,3}(\.[a-z]{2})?)$/;

const BOARD = /^[A-Za-z0-9_-]{1,100}$/;
const NUMERIC_ID = /^\d{1,15}$/;
const LEVER_ID = /^[A-Za-z0-9-]{8,64}$/;

export function isUnsupportedHost(hostname: string): boolean {
  return UNSUPPORTED_HOST.test(hostname.toLowerCase().replace(/\.$/, ""));
}

export function classifyJobUrl(input: string | URL): JobUrlKind {
  let url: URL;
  try {
    url = typeof input === "string" ? new URL(input) : input;
  } catch {
    return { kind: "generic" };
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (isUnsupportedHost(host)) return { kind: "unsupported_site" };
  const segments = url.pathname.split("/").filter(Boolean);

  if (GREENHOUSE_HOSTS.has(host)) {
    if (segments[0] === "embed" && segments[1] === "job_app") {
      const board = url.searchParams.get("for") ?? "";
      const jobId = url.searchParams.get("token") ?? "";
      if (BOARD.test(board) && NUMERIC_ID.test(jobId)) return { kind: "greenhouse", board, jobId };
      return { kind: "generic" };
    }
    const [board, jobs, jobId] = segments;
    if (board && jobs === "jobs" && jobId && BOARD.test(board) && NUMERIC_ID.test(jobId))
      return { kind: "greenhouse", board, jobId };
    return { kind: "generic" };
  }

  const instance = LEVER_HOSTS[host];
  if (instance) {
    const [site, jobId] = segments;
    if (site && jobId && BOARD.test(site) && LEVER_ID.test(jobId))
      return { kind: "lever", site, jobId, instance };
    return { kind: "generic" };
  }

  return { kind: "generic" };
}
