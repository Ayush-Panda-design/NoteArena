import type { NextFunction, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import {
  AUTH_COOKIE_NAME,
  type AuthenticatedRequest,
  authenticateSocketHandshake,
  hashPassword,
  requireAuth,
  signAuthToken,
  verifyAuthToken,
  verifyPassword,
} from "../src/lib/auth.js";

const SAMPLE_USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "host@notearena.local",
  name: "Demo Host",
  avatar: null,
};

describe("password hashing and JWT", () => {
  it("hashes and verifies passwords with bcrypt", async () => {
    const hash = await hashPassword("super-secret-pass");
    expect(hash).not.toBe("super-secret-pass");
    expect(await verifyPassword("super-secret-pass", hash)).toBe(true);
    expect(await verifyPassword("wrong-pass", hash)).toBe(false);
  });

  it("signs and verifies JWT auth tokens", () => {
    const token = signAuthToken(SAMPLE_USER);
    const decoded = verifyAuthToken(token);
    expect(decoded).toEqual(SAMPLE_USER);
    expect(verifyAuthToken("invalid.token.value")).toBeNull();
  });
});

describe("requireAuth middleware", () => {
  function makeRes() {
    const res = {
      statusCode: 200,
      body: undefined as unknown,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(payload: unknown) {
        this.body = payload;
        return this;
      },
    };
    return res;
  }

  it("rejects unauthenticated requests with 401", () => {
    const req = { cookies: {}, headers: {} } as unknown as AuthenticatedRequest;
    const res = makeRes();
    const next = vi.fn();

    requireAuth(req, res as unknown as Response, next as NextFunction);
    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("allows requests with valid httpOnly cookie JWT", () => {
    const token = signAuthToken(SAMPLE_USER);
    const req = {
      cookies: { [AUTH_COOKIE_NAME]: token },
      headers: {},
    } as unknown as AuthenticatedRequest;
    const res = makeRes();
    const next = vi.fn();

    requireAuth(req, res as unknown as Response, next as NextFunction);
    expect(next).toHaveBeenCalledOnce();
    expect(req.authUser).toEqual(SAMPLE_USER);
  });
});

describe("authenticateSocketHandshake", () => {
  it("authenticates logged-in users via cookie JWT", () => {
    const token = signAuthToken(SAMPLE_USER);
    const result = authenticateSocketHandshake(
      `${AUTH_COOKIE_NAME}=${token}`,
      undefined,
    );
    expect(result).toEqual({
      user: SAMPLE_USER,
      isGuest: false,
      nickname: "Demo Host",
    });
  });

  it("allows guest players with a nickname only", () => {
    const result = authenticateSocketHandshake(undefined, {
      nickname: "QuizWizard",
    });
    expect(result).toEqual({
      user: null,
      isGuest: true,
      nickname: "QuizWizard",
    });
  });

  it("rejects socket handshakes with neither JWT nor nickname", () => {
    expect(() => authenticateSocketHandshake(undefined, {})).toThrow(
      "Authentication or guest nickname required",
    );
  });
});
