import { type AuthUser, AuthUserSchema } from "@notearena/shared";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const AUTH_COOKIE_NAME = "notearena_token";

export function getApiBaseUrl(): string {
  return (
    process.env.API_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    "http://localhost:4000"
  );
}

export async function getServerUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }

  try {
    const res = await fetch(`${getApiBaseUrl()}/api/auth/me`, {
      headers: {
        Cookie: `${AUTH_COOKIE_NAME}=${token}`,
      },
      cache: "no-store",
    });
    if (!res.ok) {
      return null;
    }
    const body = (await res.json()) as { user?: unknown };
    const parsed = AuthUserSchema.safeParse(body.user);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Protected-route helper for Next.js Server Components.
 * Redirects unauthenticated visitors to `redirectTo` (default: `/login`).
 */
export async function requireServerAuth(
  redirectTo = "/login",
): Promise<AuthUser> {
  const user = await getServerUser();
  if (!user) {
    redirect(redirectTo);
  }
  return user;
}
