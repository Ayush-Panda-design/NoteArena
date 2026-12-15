import { createServer } from "node:http";
import { HealthResponseSchema } from "@notearena/shared";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import cors from "cors";
import express from "express";
import { Server as SocketIOServer } from "socket.io";
import { env } from "./config/env.js";
import { appRouter } from "./router.js";

const app = express();

app.use(
  cors({
    origin: env.WEB_ORIGIN,
    credentials: true,
  }),
);
app.use(express.json());

app.get("/health", (_req, res) => {
  const payload = HealthResponseSchema.parse({
    status: "ok",
    service: "api",
    timestamp: new Date().toISOString(),
  });
  res.status(200).json(payload);
});

app.use(
  "/trpc",
  createExpressMiddleware({
    router: appRouter,
  }),
);

const httpServer = createServer(app);

const io = new SocketIOServer(httpServer, {
  cors: {
    origin: env.WEB_ORIGIN,
    credentials: true,
  },
});

io.on("connection", (socket) => {
  console.log(`[api] socket connected: ${socket.id}`);
  socket.on("disconnect", () => {
    console.log(`[api] socket disconnected: ${socket.id}`);
  });
});

httpServer.listen(env.API_PORT, () => {
  console.log(`[api] listening on http://localhost:${env.API_PORT}`);
});
