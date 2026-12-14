export function nextTrapIndex(count: number, activeIndex: number, shift: boolean): number | null {
  if (count === 0) return null;
  const last = count - 1;
  if (shift) return activeIndex <= 0 ? last : null;
  return activeIndex === -1 || activeIndex === last ? 0 : null;
}
