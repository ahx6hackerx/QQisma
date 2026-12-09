import { Prisma, PrismaClient } from "@prisma/client";

// Money lives in the database as numeric(18,3) (fixed point). The API keeps
// using plain numbers, so every Decimal that comes back from Prisma is turned
// into a number once, at the client boundary. All existing arithmetic and JSON
// responses therefore keep working, while storage never sees a binary float.
function reviveMoney(value: unknown): unknown {
  if (value instanceof Prisma.Decimal) return value.toNumber();
  if (Array.isArray(value)) return value.map(reviveMoney);
  if (value instanceof Date || Buffer.isBuffer(value)) return value;
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) output[key] = reviveMoney(item);
    return output;
  }
  return value;
}

// Single shared Prisma client instance (avoids exhausting DB connections
// during dev hot-reload).
declare global {
  // eslint-disable-next-line no-var
  var __prismaBase: PrismaClient | undefined;
}

const base =
  global.__prismaBase ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  global.__prismaBase = base;
}

export const prisma = base.$extends({
  query: {
    $allModels: {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      async $allOperations({ args, query }): Promise<any> {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return reviveMoney(await query(args)) as any;
      },
    },
  },
});
