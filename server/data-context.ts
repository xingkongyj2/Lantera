import { z } from "zod";

import type { DataContext } from "../shared/data-context.ts";

export type { DataContext };

const dataContextSchema = z.object({
  cardId: z.string().regex(/^c_\d+$/),
}).strict();

export function parseDataContext(value: unknown): DataContext | undefined {
  if (value === undefined || value === null) return undefined;
  const parsed = dataContextSchema.safeParse(value);
  if (!parsed.success) {
    throw Object.assign(new Error("dataContext must name a Data card (c_<n>)"), { status: 400 });
  }
  return parsed.data;
}
