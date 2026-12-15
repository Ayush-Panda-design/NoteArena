export type LogLevel = "info" | "warn" | "error";

function writeLog(
  level: LogLevel,
  message: string,
  meta?: Record<string, unknown>,
): void {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: "api",
    message,
    ...(meta ? { meta } : {}),
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  info: (message: string, meta?: Record<string, unknown>) =>
    writeLog("info", message, meta),
  warn: (message: string, meta?: Record<string, unknown>) =>
    writeLog("warn", message, meta),
  error: (message: string, meta?: Record<string, unknown>) =>
    writeLog("error", message, meta),
};

/**
 * Centralized error reporting hook (ready to wire to Sentry/Datadog/OTel).
 */
export function reportError(
  error: unknown,
  context?: Record<string, unknown>,
): void {
  const normalized =
    error instanceof Error
      ? { name: error.name, message: error.message, stack: error.stack }
      : { message: String(error) };
  logger.error("Unhandled error", { ...normalized, ...context });
}
