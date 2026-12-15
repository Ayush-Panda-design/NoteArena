import { randomBytes } from "node:crypto";
import {
  type AuthUser,
  LoginInputSchema,
  SignupInputSchema,
} from "@notearena/shared";
import { eq, or } from "drizzle-orm";
import { type NextFunction, type Request, type Response, Router } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { db } from "../db/index.js";
import { users } from "../db/schema.js";
import {
  type AuthenticatedRequest,
  clearAuthCookie,
  hashPassword,
  requireAuth,
  setAuthCookie,
  signAuthToken,
  verifyPassword,
} from "../lib/auth.js";
import { checkRateLimit, getRedis } from "../lib/redis.js";

const OAUTH_STATE_COOKIE = "notearena_oauth_state";

const GoogleUserInfoSchema = z.object({
  sub: z.string().min(1),
  email: z.string().email(),
  name: z.string().min(1),
  picture: z.string().url().optional(),
});

async function authRateLimit(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const clientIp = req.ip ?? req.socket.remoteAddress ?? "unknown";
    const result = await checkRateLimit(
      getRedis(),
      `ratelimit:auth:${clientIp}`,
      env.AUTH_RATE_LIMIT_MAX,
      env.AUTH_RATE_LIMIT_WINDOW_SEC,
    );
    if (!result.allowed) {
      res.status(429).json({
        error: `Too many authentication attempts. Try again in ${env.AUTH_RATE_LIMIT_WINDOW_SEC}s.`,
      });
      return;
    }
    next();
  } catch {
    // Fail open if Redis is temporarily unavailable in dev
    next();
  }
}

export const authRouter = Router();

authRouter.post("/signup", authRateLimit, async (req, res, next) => {
  try {
  const parsed = SignupInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { email, name, password } = parsed.data;
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email));

  if (existing.length > 0) {
    res.status(409).json({ error: "An account with this email already exists" });
    return;
  }

  const passwordHash = await hashPassword(password);
  const [created] = await db
    .insert(users)
    .values({
      email,
      name,
      passwordHash,
      avatar: null,
    })
    .returning({
      id: users.id,
      email: users.email,
      name: users.name,
      avatar: users.avatar,
    });

  if (!created) {
    res.status(500).json({ error: "Failed to create user" });
    return;
  }

  const user: AuthUser = created;
  setAuthCookie(res, signAuthToken(user));
  res.status(201).json({ user });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/login", authRateLimit, async (req, res, next) => {
  try {
  const parsed = LoginInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { email, password } = parsed.data;
  const [found] = await db
    .select()
    .from(users)
    .where(eq(users.email, email));

  if (!found || !found.passwordHash) {
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  const valid = await verifyPassword(password, found.passwordHash);
  if (!valid) {
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  const user: AuthUser = {
    id: found.id,
    email: found.email,
    name: found.name,
    avatar: found.avatar,
  };
  setAuthCookie(res, signAuthToken(user));
  res.status(200).json({ user });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/logout", (_req, res) => {
  clearAuthCookie(res);
  res.status(200).json({ ok: true });
});

authRouter.get("/me", requireAuth, (req: AuthenticatedRequest, res) => {
  res.status(200).json({ user: req.authUser });
});

authRouter.get("/google", authRateLimit, (_req, res) => {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    res.status(501).json({ error: "Google OAuth is not configured" });
    return;
  }

  const state = randomBytes(16).toString("hex");
  res.cookie(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 10 * 60 * 1000,
    path: "/",
  });

  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: `${env.API_PUBLIC_URL}/api/auth/google/callback`,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });

  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

authRouter.get("/google/callback", async (req, res) => {
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const expectedState = (
    req.cookies as Record<string, string | undefined> | undefined
  )?.[OAUTH_STATE_COOKIE];

  res.clearCookie(OAUTH_STATE_COOKIE, { path: "/" });

  if (!code || !state || !expectedState || state !== expectedState) {
    res.redirect(`${env.WEB_ORIGIN}/login?error=oauth_state_mismatch`);
    return;
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${env.API_PUBLIC_URL}/api/auth/google/callback`,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenRes.ok) {
      res.redirect(`${env.WEB_ORIGIN}/login?error=oauth_token_exchange`);
      return;
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      res.redirect(`${env.WEB_ORIGIN}/login?error=oauth_missing_token`);
      return;
    }

    const userInfoRes = await fetch(
      "https://www.googleapis.com/oauth2/v3/userinfo",
      {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      },
    );
    if (!userInfoRes.ok) {
      res.redirect(`${env.WEB_ORIGIN}/login?error=oauth_userinfo`);
      return;
    }

    const profile = GoogleUserInfoSchema.parse(await userInfoRes.json());
    const normalizedEmail = profile.email.toLowerCase();

    const [existing] = await db
      .select()
      .from(users)
      .where(
        or(eq(users.googleId, profile.sub), eq(users.email, normalizedEmail)),
      );

    let authUser: AuthUser;
    if (existing) {
      const [updated] = await db
        .update(users)
        .set({
          googleId: profile.sub,
          name: profile.name,
          avatar: profile.picture ?? existing.avatar,
        })
        .where(eq(users.id, existing.id))
        .returning({
          id: users.id,
          email: users.email,
          name: users.name,
          avatar: users.avatar,
        });
      authUser = updated ?? {
        id: existing.id,
        email: existing.email,
        name: existing.name,
        avatar: existing.avatar,
      };
    } else {
      const [created] = await db
        .insert(users)
        .values({
          email: normalizedEmail,
          name: profile.name,
          avatar: profile.picture ?? null,
          googleId: profile.sub,
        })
        .returning({
          id: users.id,
          email: users.email,
          name: users.name,
          avatar: users.avatar,
        });
      if (!created) {
        res.redirect(`${env.WEB_ORIGIN}/login?error=oauth_create_user`);
        return;
      }
      authUser = created;
    }

    setAuthCookie(res, signAuthToken(authUser));
    res.redirect(`${env.WEB_ORIGIN}/dashboard`);
  } catch {
    res.redirect(`${env.WEB_ORIGIN}/login?error=oauth_failed`);
  }
});
