import type { Context } from "hono";
import type { z } from "zod";
import { UserError } from "./errors.ts";

export async function readBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  const body = schema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) throw new UserError("bad-request");
  return body.data;
}
