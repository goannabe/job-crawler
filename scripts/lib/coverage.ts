export const METRICS = ["statements", "branches", "functions", "lines"] as const;
export type Metric = (typeof METRICS)[number];

export type MetricSummary = { total: number; covered: number; pct: number | "Unknown" };
export type FileSummary = Record<Metric, MetricSummary>;
export type CoverageSummary = { total: FileSummary } & Record<string, FileSummary>;

export function pctOf(metric: MetricSummary): number {
  return typeof metric.pct === "number" ? metric.pct : 100;
}

export function formatPct(metric: MetricSummary): string {
  return metric.total === 0 ? "n/a" : `${pctOf(metric).toFixed(2)}%`;
}

export function lowestFiles(
  summary: CoverageSummary,
  root: string,
  count: number,
  metric: Metric = "lines",
): Array<{ file: string; summary: FileSummary }> {
  const prefix = root.endsWith("/") ? root : `${root}/`;
  return Object.entries(summary)
    .filter(([key, value]) => key !== "total" && value[metric].total > 0)
    .map(([key, value]) => ({
      file: key.startsWith(prefix) ? key.slice(prefix.length) : key,
      summary: value,
    }))
    .sort(
      (a, b) =>
        pctOf(a.summary[metric]) - pctOf(b.summary[metric]) ||
        b.summary[metric].total - a.summary[metric].total ||
        a.file.localeCompare(b.file),
    )
    .slice(0, count);
}

export function renderCoverageSummary(
  title: string,
  summary: CoverageSummary,
  root: string,
  count = 10,
): string {
  const header = ["Statements", "Branches", "Functions", "Lines"];
  const lines = [
    `## ${title}`,
    "",
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    `| ${METRICS.map((m) => `${formatPct(summary.total[m])} (${summary.total[m].covered}/${summary.total[m].total})`).join(" | ")} |`,
    "",
    `### Lowest ${count} files by line coverage`,
    "",
    "| File | Statements | Branches | Functions | Lines |",
    "| --- | --- | --- | --- | --- |",
    ...lowestFiles(summary, root, count).map(
      ({ file, summary: s }) => `| ${file} | ${METRICS.map((m) => formatPct(s[m])).join(" | ")} |`,
    ),
    "",
  ];
  return lines.join("\n");
}
