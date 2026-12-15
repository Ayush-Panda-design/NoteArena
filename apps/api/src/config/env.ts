import { config } from "dotenv";
import { z } from "zod";

config({ path: "../../.env" });

function normalizeUrl(val: string | undefined, fallback: string): string {
  const trimmed = val?.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

const vercelOrigin = process.env.VERCEL_URL
  ? `https://${process.env.VERCEL_URL}`
  : undefined;

const EnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://notearena:notearena@localhost:5432/notearena"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  API_PUBLIC_URL: z
    .string()
    .optional()
    .transform((v) => normalizeUrl(v, vercelOrigin ?? "http://localhost:4000")),
  WEB_ORIGIN: z
    .string()
    .optional()
    .transform((v) => normalizeUrl(v, vercelOrigin ?? "http://localhost:3000")),
  INGEST_URL: z
    .string()
    .optional()
    .transform((v) => normalizeUrl(v, "http://localhost:8000")),
  INGEST_CALLBACK_SECRET: z.string().default("local-ingest-secret"),
  MAX_UPLOAD_MB: z.coerce.number().int().positive().default(20),

  JWT_SECRET: z
    .string()
    .min(16)
    .default("local-dev-jwt-secret-change-in-production"),
  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),

  GEMINI_API_KEY: z.string().default(""),
  GEMINI_API_KEYS: z.string().default(""),
  GEMINI_GENERATION_MODEL: z.string().min(1).default("gemini-2.5-flash"),
  GEMINI_EMBEDDING_MODEL: z.string().min(1).default("text-embedding-004"),

  INNGEST_EVENT_KEY: z.string().default("local-dev-event-key"),
  INNGEST_SIGNING_KEY: z.string().default("local-dev-signing-key"),

  GENERATION_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  GENERATION_RATE_LIMIT_WINDOW_SEC: z.coerce
    .number()
    .int()
    .positive()
    .default(60),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  AUTH_RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().positive().default(60),
});

export const env = EnvSchema.parse(process.env);
