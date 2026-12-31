import { z, type ZodTypeAny } from 'zod';

export function okSchema<T extends ZodTypeAny>(data: T) {
  return z.object({
    code: z.number(),
    data: data.nullable(),
    msg: z.string(),
  });
}

export function pageSchema<T extends ZodTypeAny>(item: T) {
  return okSchema(
    z.object({
      list: z.array(item),
      total: z.number(),
    })
  );
}

export const booleanOkSchema = okSchema(z.boolean());
export const idOkSchema = okSchema(z.object({ id: z.number() }));

export function toIso(value: Date | string | null | undefined): string {
  if (!value) return '';
  return value instanceof Date ? value.toISOString() : value;
}
