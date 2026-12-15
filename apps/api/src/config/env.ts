import { config } from "dotenv";
import { z } from "zod";

config({ path: "../../.env" });

const EnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://notearena:notearena@localhost:5432/notearena"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  WEB_ORIGIN: z.string().url().default("http://localhost:3000"),
  INGEST_URL: z.string().url().default("http://localhost:8000"),
});

export const env = EnvSchema.parse(process.env);
