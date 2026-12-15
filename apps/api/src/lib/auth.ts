import { z } from "zod";

export const DEMO_HOST_ID = "11111111-1111-4111-8111-111111111111";

const UuidSchema = z.string().uuid();

/**
 * Resolves the acting user ID from the `x-user-id` header until JWT auth
 * is wired in a later phase. Falls back to the seeded Demo Host user.
 */
export function resolveUserId(
  headerValue: string | string[] | undefined,
): string {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (!raw) {
    return DEMO_HOST_ID;
  }
  const parsed = UuidSchema.safeParse(raw.trim());
  return parsed.success ? parsed.data : DEMO_HOST_ID;
}
