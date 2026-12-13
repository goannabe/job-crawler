const entries = new Map<number, unknown>();

export const jobDetailCache = {
  get<T>(id: number): T | undefined {
    return entries.get(id) as T | undefined;
  },
  set(id: number, value: unknown): void {
    entries.set(id, value);
  },
  has(id: number): boolean {
    return entries.has(id);
  },
};

export function clearJobDetailCache(): void {
  entries.clear();
}
