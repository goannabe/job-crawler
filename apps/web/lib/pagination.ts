export type PageItem = number | "ellipsis";

export function pageWindow(current: number, total: number, siblings = 2): PageItem[] {
  if (total < 1) return [];
  const page = Math.min(Math.max(Math.trunc(current) || 1, 1), total);
  const wanted = new Set<number>([1, total]);
  for (let p = page - siblings; p <= page + siblings; p++) {
    if (p >= 1 && p <= total) wanted.add(p);
  }
  const sorted = [...wanted].sort((a, b) => a - b);
  const items: PageItem[] = [];
  let previous = 0;
  for (const p of sorted) {
    const gap = p - previous;
    if (previous > 0 && gap === 2) items.push(previous + 1);
    else if (previous > 0 && gap > 2) items.push("ellipsis");
    items.push(p);
    previous = p;
  }
  return items;
}
