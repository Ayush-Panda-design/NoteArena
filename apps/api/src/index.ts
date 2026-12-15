import { createServer } from "node:http";
import { HealthResponseSchema } from "@notearena/shared";
import { createAdapter } from "@socket.io/redis-adapter";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { serve } from "inngest/express";
import { Redis } from "ioredis";
import { Server as SocketIOServer } from "socket.io";
import { env } from "./config/env.js";
import { initGameEngine } from "./game/instance.js";
import { inngest } from "./inngest/client.js";
import { inngestFunctions } from "./inngest/functions.js";
import { authenticateSocketHandshake } from "./lib/auth.js";
import { authRouter } from "./routes/auth.js";
import { documentsRouter } from "./routes/documents.js";
import { appRouter } from "./router.js";
import { createContext } from "./trpc.js";

const app = express();

app.use(
  cors({
    origin: env.WEB_ORIGIN,
    credentials: true,
  }),
);
app.use(cookieParser());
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
  "/api/inngest",
  serve({
    client: inngest,
    functions: inngestFunctions,
  }),
);

app.use("/api/auth", authRouter);
app.use("/api", documentsRouter);

app.use(
  "/trpc",
  createExpressMiddleware({
    router: appRouter,
    createContext,
  }),
);

const httpServer = createServer(app);

const io = new SocketIOServer(httpServer, {
  cors: {
    origin: env.WEB_ORIGIN,
    credentials: true,
  },
});

async function attachRedisAdapter(): Promise<void> {
  try {
    const pubClient = new Redis(env.REDIS_URL, { lazyConnect: true });
    const subClient = pubClient.duplicate();
    await Promise.all([pubClient.connect(), subClient.connect()]);
    io.adapter(createAdapter(pubClient, subClient));
    console.log("[api] Socket.io Redis adapter attached");
  } catch {
    console.warn(
      "[api] Redis unavailable at startup; using default in-memory Socket.io adapter",
    );
  }
}

void attachRedisAdapter();

const gameEngine = initGameEngine(io);

io.use((socket, next) => {
  try {
    const authResult = authenticateSocketHandshake(
      socket.handshake.headers.cookie,
      socket.handshake.auth as Record<string, unknown> | undefined,
    );
    socket.data.auth = authResult;
    next();
  } catch (error: unknown) {
    next(
      error instanceof Error
        ? error
        : new Error("Authentication or guest nickname required"),
    );
  }
});

io.on("connection", (socket) => {
  gameEngine.registerSocket(socket);
});

httpServer.listen(env.API_PORT, () => {
  console.log(`[api] listening on http://localhost:${env.API_PORT}`);
});
