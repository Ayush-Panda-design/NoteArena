import { initTRPC } from "@trpc/server";
import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import { resolveUserId } from "./lib/auth.js";

export interface TrpcContext {
  userId: string;
}

export function createContext({ req }: CreateExpressContextOptions): TrpcContext {
  return {
    userId: resolveUserId(req.headers["x-user-id"]),
  };
}

const t = initTRPC.context<TrpcContext>().create();

export const router = t.router;
export const publicProcedure = t.procedure;
