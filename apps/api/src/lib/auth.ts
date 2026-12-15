import {
  type AuthUser,
  AuthUserSchema,
  GuestNicknameSchema,
} from "@notearena/shared";
import bcrypt from "bcryptjs";
import { parse as parseCookie } from "cookie";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export const AUTH_COOKIE_NAME = "notearena_token";
const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(
  password: string,
  passwordHash: string,
): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

export function signAuthToken(user: AuthUser): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      avatar: user.avatar,
    },
    env.JWT_SECRET,
    { expiresIn: TOKEN_TTL_SECONDS },
  );
}

export function verifyAuthToken(token: string): AuthUser | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (typeof decoded !== "object" || decoded === null) {
      return null;
    }
    const parsed = AuthUserSchema.safeParse({
      id: decoded.sub,
      email: "email" in decoded ? decoded.email : undefined,
      name: "name" in decoded ? decoded.name : undefined,
      avatar: "avatar" in decoded ? decoded.avatar : null,
    });
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function extractAuthToken(
  cookies: Record<string, string | undefined> | undefined,
  authorizationHeader: string | undefined,
): string | null {
  const cookieToken = cookies?.[AUTH_COOKIE_NAME];
  if (cookieToken) {
    return cookieToken;
  }
  if (authorizationHeader?.startsWith("Bearer ")) {
    const bearer = authorizationHeader.slice(7).trim();
    return bearer.length > 0 ? bearer : null;
  }
  return null;
}

export function setAuthCookie(res: Response, token: string): void {
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: TOKEN_TTL_SECONDS * 1000,
  });
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  const token = extractAuthToken(
    req.cookies as Record<string, string | undefined> | undefined,
    req.headers.authorization,
  );
  if (!token) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  const user = verifyAuthToken(token);
  if (!user) {
    res.status(401).json({ error: "Invalid or expired session" });
    return;
  }

  req.authUser = user;
  next();
}

export type SocketAuthResult =
  | { user: AuthUser; isGuest: false; nickname: string }
  | { user: null; isGuest: true; nickname: string };

export function authenticateSocketHandshake(
  cookieHeader: string | undefined,
  authPayload: Record<string, unknown> | undefined,
): SocketAuthResult {
  const parsedCookies = cookieHeader ? parseCookie(cookieHeader) : {};
  const rawToken =
    parsedCookies[AUTH_COOKIE_NAME] ??
    (typeof authPayload?.token === "string" ? authPayload.token : undefined);

  if (rawToken) {
    const user = verifyAuthToken(rawToken);
    if (user) {
      return { user, isGuest: false, nickname: user.name };
    }
  }

  const nicknameResult = GuestNicknameSchema.safeParse(authPayload?.nickname);
  if (nicknameResult.success) {
    return {
      user: null,
      isGuest: true,
      nickname: nicknameResult.data,
    };
  }

  throw new Error("Authentication or guest nickname required");
}
