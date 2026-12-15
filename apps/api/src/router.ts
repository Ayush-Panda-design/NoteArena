import { HealthResponseSchema } from "@notearena/shared";
import { publicProcedure, router } from "./trpc.js";

export const appRouter = router({
  health: publicProcedure.output(HealthResponseSchema).query(() => ({
    status: "ok",
    service: "api",
    timestamp: new Date().toISOString(),
  })),
});

export type AppRouter = typeof appRouter;
