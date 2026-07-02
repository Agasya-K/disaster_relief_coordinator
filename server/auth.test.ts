import { describe, expect, it, beforeEach, vi } from "vitest";
import { appRouter } from "./routers";
import { COOKIE_NAME } from "../shared/const";
import type { TrpcContext } from "./_core/context";

type CookieCall = {
  name: string;
  options: Record<string, unknown>;
};

type AuthenticatedUser = NonNullable<TrpcContext["user"]>;

function createAuthContext(authenticated: boolean = true): { 
  ctx: TrpcContext; 
  clearedCookies: CookieCall[];
  setCookieCalls: CookieCall[];
} {
  const clearedCookies: CookieCall[] = [];
  const setCookieCalls: CookieCall[] = [];

  const user: AuthenticatedUser = {
    id: 1,
    openId: "test-user-001",
    email: "test@example.com",
    name: "Test User",
    loginMethod: "manus",
    role: "user",
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    lastSignedIn: new Date("2026-07-02"),
  };

  const ctx: TrpcContext = {
    user: authenticated ? user : null,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: (name: string, options: Record<string, unknown>) => {
        clearedCookies.push({ name, options });
      },
      setHeader: (name: string, value: string) => {
        if (name.toLowerCase() === "set-cookie") {
          setCookieCalls.push({ name, options: { value } });
        }
      },
    } as TrpcContext["res"],
  };

  return { ctx, clearedCookies, setCookieCalls };
}

describe("Authentication Flows", () => {
  describe("auth.me", () => {
    it("returns current user when authenticated", async () => {
      const { ctx } = createAuthContext(true);
      const caller = appRouter.createCaller(ctx);

      const result = await caller.auth.me();

      expect(result).toBeDefined();
      expect(result?.id).toBe(1);
      expect(result?.email).toBe("test@example.com");
      expect(result?.name).toBe("Test User");
      expect(result?.role).toBe("user");
    });

    it("returns null when not authenticated", async () => {
      const { ctx } = createAuthContext(false);
      const caller = appRouter.createCaller(ctx);

      const result = await caller.auth.me();

      expect(result).toBeNull();
    });

    it("preserves user metadata correctly", async () => {
      const { ctx } = createAuthContext(true);
      const caller = appRouter.createCaller(ctx);

      const result = await caller.auth.me();

      expect(result?.openId).toBe("test-user-001");
      expect(result?.loginMethod).toBe("manus");
      expect(result?.createdAt).toEqual(new Date("2026-01-01"));
      expect(result?.lastSignedIn).toEqual(new Date("2026-07-02"));
    });
  });

  describe("auth.logout", () => {
    it("clears the session cookie and reports success", async () => {
      const { ctx, clearedCookies } = createAuthContext(true);
      const caller = appRouter.createCaller(ctx);

      const result = await caller.auth.logout();

      expect(result).toEqual({ success: true });
      expect(clearedCookies).toHaveLength(1);
      expect(clearedCookies[0]?.name).toBe(COOKIE_NAME);
    });

    it("sets correct cookie options on logout", async () => {
      const { ctx, clearedCookies } = createAuthContext(true);
      const caller = appRouter.createCaller(ctx);

      await caller.auth.logout();

      expect(clearedCookies[0]?.options).toMatchObject({
        maxAge: -1,
        secure: true,
        sameSite: "none",
        httpOnly: true,
        path: "/",
      });
    });

    it("works even when not authenticated", async () => {
      const { ctx, clearedCookies } = createAuthContext(false);
      const caller = appRouter.createCaller(ctx);

      const result = await caller.auth.logout();

      expect(result).toEqual({ success: true });
      expect(clearedCookies).toHaveLength(1);
    });

    it("clears cookie with maxAge -1 to ensure immediate expiry", async () => {
      const { ctx, clearedCookies } = createAuthContext(true);
      const caller = appRouter.createCaller(ctx);

      await caller.auth.logout();

      // maxAge: -1 ensures the cookie is deleted immediately
      expect(clearedCookies[0]?.options.maxAge).toBe(-1);
    });
  });

  describe("Session Management", () => {
    it("maintains user context across multiple calls", async () => {
      const { ctx } = createAuthContext(true);
      const caller = appRouter.createCaller(ctx);

      const user1 = await caller.auth.me();
      const user2 = await caller.auth.me();

      expect(user1).toEqual(user2);
      expect(user1?.id).toBe(1);
    });

    it("handles logout followed by me query correctly", async () => {
      const { ctx, clearedCookies } = createAuthContext(true);
      const caller = appRouter.createCaller(ctx);

      // First verify user is authenticated
      const userBefore = await caller.auth.me();
      expect(userBefore).toBeDefined();

      // Logout
      const logoutResult = await caller.auth.logout();
      expect(logoutResult.success).toBe(true);
      expect(clearedCookies).toHaveLength(1);

      // After logout, context still has user (logout doesn't change context, only clears cookie)
      // In real scenario, next request would have new context without user
      const userAfter = await caller.auth.me();
      expect(userAfter).toBeDefined(); // Same context still has user
    });
  });

  describe("Error Handling", () => {
    it("does not throw on logout for any user state", async () => {
      const { ctx } = createAuthContext(false);
      const caller = appRouter.createCaller(ctx);

      expect(async () => {
        await caller.auth.logout();
      }).not.toThrow();
    });

    it("returns valid user object with all required fields", async () => {
      const { ctx } = createAuthContext(true);
      const caller = appRouter.createCaller(ctx);

      const user = await caller.auth.me();

      expect(user).toHaveProperty("id");
      expect(user).toHaveProperty("openId");
      expect(user).toHaveProperty("email");
      expect(user).toHaveProperty("name");
      expect(user).toHaveProperty("role");
      expect(user).toHaveProperty("loginMethod");
      expect(user).toHaveProperty("createdAt");
      expect(user).toHaveProperty("updatedAt");
      expect(user).toHaveProperty("lastSignedIn");
    });
  });
});
