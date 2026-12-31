export interface ApiResponse<T = unknown> {
  code: number;
  data: T;
  msg: string;
}

export interface PageResult<T = unknown> {
  list: T[];
  total: number;
}

export function ok<T>(data: T, msg = 'ok'): ApiResponse<T> {
  return { code: 0, data, msg };
}

export function fail(code: number, msg: string): ApiResponse<null> {
  return { code, data: null, msg };
}

export function pageResult<T>(list: T[], total: number): ApiResponse<PageResult<T>> {
  return ok({ list, total });
}
