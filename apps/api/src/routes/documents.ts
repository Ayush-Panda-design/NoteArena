import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { type DocumentProgressEvent } from "@notearena/shared";
import { eq } from "drizzle-orm";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { env } from "../config/env.js";
import { db } from "../db/index.js";
import { documents } from "../db/schema.js";
import { inngest } from "../inngest/client.js";
import { type AuthenticatedRequest, requireAuth } from "../lib/auth.js";
import { progressHub } from "../lib/progress.js";

const ALLOWED_EXTENSIONS = new Set([".pdf", ".docx", ".txt", ".csv", ".xlsx"]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_MB * 1024 * 1024,
  },
});

const IngestCallbackBodySchema = z.object({
  document_id: z.string().uuid(),
  status: z.enum(["processing", "ready", "failed"]),
  stage: z.enum(["parsing", "chunking", "embedding", "ready", "failed"]),
  page_count: z.number().int().nonnegative().default(0),
  chunk_count: z.number().int().nonnegative().default(0),
  error: z.string().nullable().optional(),
});

export const documentsRouter = Router();

documentsRouter.post(
  "/documents/upload",
  requireAuth,
  upload.single("file"),
  async (req: AuthenticatedRequest, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: "Missing multipart file field 'file'" });
      return;
    }

    const safeName = basename(file.originalname || "upload");
    const ext = extname(safeName).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      res.status(415).json({
        error: `Unsupported file type '${ext || "unknown"}'. Allowed: PDF, DOCX, TXT, CSV, XLSX.`,
      });
      return;
    }

    const ownerId = req.authUser!.id;
    const documentId = randomUUID();
    const uploadDir = join(process.cwd(), "uploads", documentId);
    const filePath = join(uploadDir, safeName);

    await mkdir(uploadDir, { recursive: true });
    await writeFile(filePath, file.buffer);

    await db.insert(documents).values({
      id: documentId,
      ownerId,
      filename: safeName,
      mimeType: file.mimetype || "application/octet-stream",
      status: "pending",
      pageCount: 0,
    });

    await inngest.send({
      name: "document/uploaded",
      data: {
        documentId,
        filePath,
        filename: safeName,
        mimeType: file.mimetype || "application/octet-stream",
      },
    });

    res.status(202).json({
      documentId,
      filename: safeName,
      status: "pending",
    });
  },
);

documentsRouter.post("/ingest-callback", async (req, res) => {
  const secret = req.headers["x-ingest-secret"];
  if (
    env.INGEST_CALLBACK_SECRET &&
    secret !== env.INGEST_CALLBACK_SECRET
  ) {
    res.status(401).json({ error: "Invalid ingest callback secret" });
    return;
  }

  const parsed = IngestCallbackBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const payload = parsed.data;
  if (payload.status === "ready" || payload.status === "failed") {
    await db
      .update(documents)
      .set({
        status: payload.status,
        ...(payload.page_count > 0 ? { pageCount: payload.page_count } : {}),
      })
      .where(eq(documents.id, payload.document_id));
  } else {
    await db
      .update(documents)
      .set({ status: "processing" })
      .where(eq(documents.id, payload.document_id));
  }

  const event: DocumentProgressEvent = {
    documentId: payload.document_id,
    status: payload.status,
    stage: payload.stage,
    pageCount: payload.page_count,
    chunkCount: payload.chunk_count,
    error: payload.error ?? null,
  };
  progressHub.publish(event);

  res.status(200).json({ ok: true });
});

documentsRouter.get(
  "/documents/:id/progress",
  requireAuth,
  (req: AuthenticatedRequest, res) => {
  const idParse = z.string().uuid().safeParse(req.params.id);
  if (!idParse.success) {
    res.status(400).json({ error: "Invalid document ID" });
    return;
  }
  const documentId = idParse.data;

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  const sendEvent = (event: DocumentProgressEvent) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
    if (event.status === "ready" || event.status === "failed") {
      res.end();
    }
  };

  const latest = progressHub.getLatest(documentId);
  if (latest) {
    sendEvent(latest);
    if (latest.status === "ready" || latest.status === "failed") {
      return;
    }
  }

  const unsubscribe = progressHub.subscribe(documentId, sendEvent);
  const heartbeat = setInterval(() => {
    res.write(": keepalive\n\n");
  }, 15_000);

  req.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});
