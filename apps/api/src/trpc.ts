import type { AuthUser } from "@notearena/shared";
import { initTRPC, TRPCError } from "@trpc/server";
import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import { extractAuthToken, verifyAuthToken } from "./lib/auth.js";

export interface TrpcContext {
  user: AuthUser | null;
}

export function createContext({ req }: CreateExpressContextOptions): TrpcContext {
  const token = extractAuthToken(
    req.cookies as Record<string, string | undefined> | undefined,
    req.headers.authorization,
  );
  const user = token ? verifyAuthToken(token) : null;
  return { user };
}

const t = initTRPC.context<TrpcContext>().create();

export const router = t.router;
export const publicProcedure = t.procedure;

export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.user) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "You must be logged in to perform this action",
    });
  }
  return next({
    ctx: {
      user: ctx.user,
    },
  });
});
