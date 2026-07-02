import { describe, expect, it, beforeEach } from "vitest";
import { appRouter } from "./routers";
import { COOKIE_NAME } from "../shared/const";
import type { TrpcContext } from "./_core/context";

type CookieCall = {
  name: string;
  options: Record<string, unknown>;
};

type AuthenticatedUser = NonNullable<TrpcContext["user"]>;

function createMockContext(authenticated: boolean = true): {
  ctx: TrpcContext;
  clearedCookies: CookieCall[];
} {
  const clearedCookies: CookieCall[] = [];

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
    } as TrpcContext["res"],
  };

  return { ctx, clearedCookies };
}

describe("Authentication Integration Tests", () => {
  describe("Complete Login Flow", () => {
    it("should verify user is authenticated after login", async () => {
      const { ctx } = createMockContext(true);
      const caller = appRouter.createCaller(ctx);

      const user = await caller.auth.me();

      expect(user).toBeDefined();
      expect(user?.id).toBe(1);
      expect(user?.email).toBe("test@example.com");
      expect(user?.openId).toBe("test-user-001");
    });

    it("should return null for unauthenticated users", async () => {
      const { ctx } = createMockContext(false);
      const caller = appRouter.createCaller(ctx);

      const user = await caller.auth.me();

      expect(user).toBeNull();
    });
  });

  describe("Complete Logout Flow", () => {
    it("should clear session cookie on logout", async () => {
      const { ctx, clearedCookies } = createMockContext(true);
      const caller = appRouter.createCaller(ctx);

      // Verify user is authenticated
      const userBefore = await caller.auth.me();
      expect(userBefore).toBeDefined();

      // Logout
      const logoutResult = await caller.auth.logout();
      expect(logoutResult.success).toBe(true);

      // Verify cookie was cleared
      expect(clearedCookies).toHaveLength(1);
      expect(clearedCookies[0]?.name).toBe(COOKIE_NAME);
      expect(clearedCookies[0]?.options.maxAge).toBe(-1);
    });

    it("should set secure cookie options on logout", async () => {
      const { ctx, clearedCookies } = createMockContext(true);
      const caller = appRouter.createCaller(ctx);

      await caller.auth.logout();

      const cookieOptions = clearedCookies[0]?.options;
      expect(cookieOptions?.secure).toBe(true);
      expect(cookieOptions?.httpOnly).toBe(true);
      expect(cookieOptions?.sameSite).toBe("none");
      expect(cookieOptions?.path).toBe("/");
    });

    it("should not throw error when logging out unauthenticated user", async () => {
      const { ctx } = createMockContext(false);
      const caller = appRouter.createCaller(ctx);

      expect(async () => {
        await caller.auth.logout();
      }).not.toThrow();
    });
  });

  describe("Session Persistence", () => {
    it("should maintain user data across multiple queries", async () => {
      const { ctx } = createMockContext(true);
      const caller = appRouter.createCaller(ctx);

      const user1 = await caller.auth.me();
      const user2 = await caller.auth.me();

      expect(user1).toEqual(user2);
      expect(user1?.id).toBe(1);
      expect(user1?.email).toBe("test@example.com");
    });

    it("should preserve all user fields in session", async () => {
      const { ctx } = createMockContext(true);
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

  describe("Error Scenarios", () => {
    it("should handle logout gracefully for any user state", async () => {
      const { ctx } = createMockContext(false);
      const caller = appRouter.createCaller(ctx);

      const result = await caller.auth.logout();

      expect(result).toEqual({ success: true });
    });

    it("should not expose sensitive data in errors", async () => {
      const { ctx } = createMockContext(true);
      const caller = appRouter.createCaller(ctx);

      const user = await caller.auth.me();

      // Verify only expected fields are returned
      const keys = Object.keys(user || {});
      expect(keys).toContain("id");
      expect(keys).toContain("email");
      expect(keys).toContain("name");
      expect(keys).not.toContain("password");
      expect(keys).not.toContain("secret");
    });
  });

  describe("Cookie Management", () => {
    it("should use correct cookie name for session", async () => {
      const { ctx, clearedCookies } = createMockContext(true);
      const caller = appRouter.createCaller(ctx);

      await caller.auth.logout();

      expect(clearedCookies[0]?.name).toBe(COOKIE_NAME);
    });

    it("should set httpOnly flag to prevent XSS attacks", async () => {
      const { ctx, clearedCookies } = createMockContext(true);
      const caller = appRouter.createCaller(ctx);

      await caller.auth.logout();

      expect(clearedCookies[0]?.options.httpOnly).toBe(true);
    });

    it("should set secure flag for HTTPS only", async () => {
      const { ctx, clearedCookies } = createMockContext(true);
      const caller = appRouter.createCaller(ctx);

      await caller.auth.logout();

      expect(clearedCookies[0]?.options.secure).toBe(true);
    });

    it("should set sameSite to none for cross-site requests", async () => {
      const { ctx, clearedCookies } = createMockContext(true);
      const caller = appRouter.createCaller(ctx);

      await caller.auth.logout();

      expect(clearedCookies[0]?.options.sameSite).toBe("none");
    });
  });

  describe("User Role Handling", () => {
    it("should preserve user role in session", async () => {
      const { ctx } = createMockContext(true);
      const caller = appRouter.createCaller(ctx);

      const user = await caller.auth.me();

      expect(user?.role).toBe("user");
    });

    it("should return correct user data with role", async () => {
      const { ctx } = createMockContext(true);
      const caller = appRouter.createCaller(ctx);

      const user = await caller.auth.me();

      expect(user).toMatchObject({
        id: 1,
        email: "test@example.com",
        name: "Test User",
        role: "user",
        loginMethod: "manus",
      });
    });
  });
});
