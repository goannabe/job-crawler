import { APP_CONFIG } from "../config";

export interface Page<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
}

export function normalizePaging(page?: number, pageSize?: number) {
  const { defaultPageSize, maxPageSize } = APP_CONFIG.pagination;
  return {
    page: Math.max(Math.trunc(page ?? 1), 1),
    pageSize: Math.min(Math.max(Math.trunc(pageSize ?? defaultPageSize), 1), maxPageSize),
  };
}
