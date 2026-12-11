export const SEVERITIES = ["info", "low", "moderate", "high", "critical"] as const;
export type Severity = (typeof SEVERITIES)[number];

export type Advisory = {
  id: string;
  title: string;
  severity: Severity;
  url: string;
  packages: string[];
};

export type AllowEntry = { id: string; reason: string };

export type AuditReport = {
  error?: { summary?: string };
  metadata?: { vulnerabilities?: Partial<Record<Severity | "total", number>> };
  vulnerabilities?: Record<string, VulnerabilityNode>;
};

type VulnerabilityNode = {
  name: string;
  severity: Severity;
  via: Array<string | { title?: string; url?: string; severity?: Severity; name?: string }>;
};

export type Evaluation = {
  blocking: Advisory[];
  allowed: Array<Advisory & { reason: string }>;
  other: Advisory[];
  stale: AllowEntry[];
};

export type Decision =
  | { status: "error"; message: string }
  | { status: "ok" | "blocked"; report: AuditReport; evaluation: Evaluation };

export function isSeverity(value: unknown): value is Severity {
  return typeof value === "string" && (SEVERITIES as readonly string[]).includes(value);
}

export function severityRank(severity: Severity): number {
  return SEVERITIES.indexOf(severity);
}

export function advisoryId(url: string): string {
  return url.split("/").filter(Boolean).pop() ?? url;
}

export function extractAdvisories(report: AuditReport): Advisory[] {
  const byId = new Map<string, Advisory>();
  for (const node of Object.values(report.vulnerabilities ?? {})) {
    for (const via of node.via) {
      if (typeof via === "string" || !via.url || !isSeverity(via.severity)) continue;
      const id = advisoryId(via.url);
      const existing = byId.get(id);
      const pkg = via.name ?? node.name;
      if (existing) {
        if (!existing.packages.includes(pkg)) existing.packages.push(pkg);
        continue;
      }
      byId.set(id, {
        id,
        title: via.title ?? id,
        severity: via.severity,
        url: via.url,
        packages: [pkg],
      });
    }
  }
  return [...byId.values()].sort(
    (a, b) => severityRank(b.severity) - severityRank(a.severity) || a.id.localeCompare(b.id),
  );
}

export function evaluate(
  advisories: Advisory[],
  failOn: Severity,
  allow: AllowEntry[],
): Evaluation {
  const reasons = new Map(allow.map((entry) => [entry.id, entry.reason]));
  const result: Evaluation = {
    blocking: [],
    allowed: [],
    other: [],
    stale: allow.filter((entry) => !advisories.some((advisory) => advisory.id === entry.id)),
  };
  for (const advisory of advisories) {
    if (severityRank(advisory.severity) < severityRank(failOn)) {
      result.other.push(advisory);
      continue;
    }
    const reason = reasons.get(advisory.id);
    if (reason === undefined) result.blocking.push(advisory);
    else result.allowed.push({ ...advisory, reason });
  }
  return result;
}

export function decideAudit(text: string, failOn: Severity, allow: AllowEntry[]): Decision {
  let report: AuditReport;
  try {
    report = JSON.parse(text) as AuditReport;
  } catch {
    return { status: "error", message: "npm audit output is not valid JSON" };
  }
  if (!report || typeof report !== "object" || Array.isArray(report)) {
    return { status: "error", message: "npm audit output is not a JSON object" };
  }
  if (report.error) {
    return {
      status: "error",
      message: `npm audit failed: ${report.error.summary ?? "unknown error"}`,
    };
  }
  const advisories = extractAdvisories(report);
  const counts = report.metadata?.vulnerabilities ?? {};
  const reported = SEVERITIES.filter((s) => severityRank(s) >= severityRank(failOn)).reduce(
    (sum, s) => sum + (counts[s] ?? 0),
    0,
  );
  if (reported > 0 && advisories.length === 0) {
    return {
      status: "error",
      message: `npm audit reports ${reported} vulnerabilities at ${failOn} or above but no advisory could be read from the output`,
    };
  }
  const evaluation = evaluate(advisories, failOn, allow);
  return { status: evaluation.blocking.length ? "blocked" : "ok", report, evaluation };
}

export function parseAllowList(raw: unknown): AllowEntry[] {
  if (!Array.isArray(raw)) throw new Error("Allow-list must be a JSON array");
  return raw.map((entry, index) => {
    const id = (entry as { id?: unknown })?.id;
    const reason = (entry as { reason?: unknown })?.reason;
    if (typeof id !== "string" || !id || typeof reason !== "string" || !reason.trim()) {
      throw new Error(`Allow-list entry ${index} needs a non-empty "id" and "reason"`);
    }
    return { id, reason };
  });
}

function row(advisory: Advisory, extra?: string): string {
  const cells = [
    advisory.severity,
    `[${advisory.id}](${advisory.url})`,
    advisory.packages.join(", "),
    advisory.title.replaceAll("|", "\\|"),
  ];
  if (extra !== undefined) cells.push(extra.replaceAll("|", "\\|"));
  return `| ${cells.join(" | ")} |`;
}

export function renderAuditSummary(
  report: AuditReport,
  evaluation: Evaluation,
  failOn: Severity,
): string {
  const counts = report.metadata?.vulnerabilities ?? {};
  const lines = [
    "## npm audit (production dependencies)",
    "",
    `Gate: fail on **${failOn}** or above unless the advisory is in the allow-list.`,
    "",
    "| info | low | moderate | high | critical | total |",
    "| --- | --- | --- | --- | --- | --- |",
    `| ${["info", "low", "moderate", "high", "critical", "total"]
      .map((key) => counts[key as Severity | "total"] ?? 0)
      .join(" | ")} |`,
    "",
    evaluation.blocking.length
      ? `**Blocking: ${evaluation.blocking.length}**`
      : "**Blocking: none**",
    "",
  ];
  const head = ["| Severity | Advisory | Packages | Title |", "| --- | --- | --- | --- |"];
  if (evaluation.blocking.length) {
    lines.push(...head, ...evaluation.blocking.map((a) => row(a)), "");
  }
  if (evaluation.allowed.length) {
    lines.push(
      "### Allow-listed",
      "",
      "| Severity | Advisory | Packages | Title | Reason |",
      "| --- | --- | --- | --- | --- |",
      ...evaluation.allowed.map((a) => row(a, a.reason)),
      "",
    );
  }
  if (evaluation.stale.length) {
    lines.push(
      "### Stale allow-list entries (no longer reported, remove them)",
      "",
      ...evaluation.stale.map((entry) => `- ${entry.id}`),
      "",
    );
  }
  if (evaluation.other.length) {
    lines.push("### Below the gate", "", ...head, ...evaluation.other.map((a) => row(a)), "");
  }
  return lines.join("\n");
}
