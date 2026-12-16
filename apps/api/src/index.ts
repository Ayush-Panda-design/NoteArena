import { createServer } from "node:http";
import { HealthResponseSchema } from "@notearena/shared";
import { createAdapter } from "@socket.io/redis-adapter";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { serve } from "inngest/express";
import { Redis } from "ioredis";
import multer from "multer";
import { Server as SocketIOServer } from "socket.io";
import { ZodError } from "zod";
import { env } from "./config/env.js";
import { initGameEngine } from "./game/instance.js";
import { inngest } from "./inngest/client.js";
import { inngestFunctions } from "./inngest/functions.js";
import { authenticateSocketHandshake } from "./lib/auth.js";
import { logger, reportError } from "./lib/logger.js";
import { authRouter } from "./routes/auth.js";
import { documentsRouter } from "./routes/documents.js";
import { appRouter } from "./router.js";
import { createContext } from "./trpc.js";

process.on("unhandledRejection", (reason) => {
  reportError(reason, { source: "unhandledRejection" });
});

process.on("uncaughtException", (error) => {
  reportError(error, { source: "uncaughtException" });
});

const app = express();

const allowedOriginBase = env.WEB_ORIGIN.replace(/\/+$/, "");

app.use(
  cors({
    origin: (origin, callback) => {
      if (
        !origin ||
        origin === allowedOriginBase ||
        origin.endsWith(".vercel.app") ||
        origin.startsWith("http://localhost:")
      ) {
        callback(null, true);
        return;
      }
      callback(new Error(`CORS blocked origin: ${origin}`));
    },
    credentials: true,
  }),
);
app.use(cookieParser());
app.use(express.json());

app.use((req, res, next) => {
  const start = Date.now();
  res.on("finish", () => {
    logger.info("http_request", {
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Date.now() - start,
    });
  });
  next();
});

app.get("/health", (_req, res) => {
  const payload = HealthResponseSchema.parse({
    status: "ok",
    service: "api",
    timestamp: new Date().toISOString(),
  });
  res.status(200).json(payload);
});

app.get("/api/health", (_req, res) => {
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

// Global Express error handler
app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({
        error: `File exceeds maximum upload size of ${env.MAX_UPLOAD_MB} MB`,
      });
      return;
    }
    res.status(400).json({ error: err.message });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({ error: err.flatten() });
    return;
  }

  const errCode =
    typeof err === "object" && err !== null && "code" in err
      ? (err as { code?: unknown }).code
      : undefined;
  if (errCode === "ECONNREFUSED") {
    reportError(err, { path: req.path, method: req.method });
    res.status(503).json({
      error:
        "Database unavailable. Start PostgreSQL & Redis (e.g. docker compose up -d) and run pnpm db:migrate.",
    });
    return;
  }

  reportError(err, { path: req.path, method: req.method });
  res.status(500).json({
    error:
      env.NODE_ENV === "production"
        ? "Internal server error"
        : err instanceof Error
          ? err.message
          : "Internal server error",
  });
});

const httpServer = createServer(app);

const io = new SocketIOServer(httpServer, {
  cors: {
    origin: env.WEB_ORIGIN,
    credentials: true,
  },
});

async function attachRedisAdapter(): Promise<void> {
  if (process.env.VERCEL) {
    return;
  }
  try {
    const pubClient = new Redis(env.REDIS_URL, { lazyConnect: true });
    const subClient = pubClient.duplicate();
    pubClient.on("error", () => {});
    subClient.on("error", () => {});
    await Promise.all([pubClient.connect(), subClient.connect()]);
    io.adapter(createAdapter(pubClient, subClient));
    logger.info("Socket.io Redis adapter attached");
  } catch {
    logger.warn(
      "Redis unavailable at startup; using default in-memory Socket.io adapter",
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

if (!process.env.VERCEL) {
  httpServer.listen(env.API_PORT, () => {
    logger.info(`API server listening on http://localhost:${env.API_PORT}`);
  });
}

export default app;
