import { Redis } from "ioredis";
import { env } from "../config/env.js";

let redisClient: Redis | null = null;

export function getRedis(): Redis {
  if (!redisClient) {
    redisClient = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: true,
    });
    redisClient.on("error", () => {
      // Errors are handled gracefully by callers; avoid unhandled EventEmitter crashes
    });
  }
  return redisClient;
}

export interface RateLimitCounter {
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
}

export async function checkRateLimit(
  counter: RateLimitCounter,
  key: string,
  maxRequests: number,
  windowSec: number,
): Promise<RateLimitResult> {
  const count = await counter.incr(key);
  if (count === 1) {
    await counter.expire(key, windowSec);
  }
  return {
    allowed: count <= maxRequests,
    remaining: Math.max(0, maxRequests - count),
    limit: maxRequests,
  };
}
