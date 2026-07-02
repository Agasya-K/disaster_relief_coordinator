import { getLoginUrl } from "@/const";
import { trpc } from "@/lib/trpc";
import { TRPCClientError } from "@trpc/client";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";

type UseAuthOptions = {
  redirectOnUnauthenticated?: boolean;
  redirectPath?: string;
  showErrorToasts?: boolean;
};

export function useAuthWithErrorHandling(options?: UseAuthOptions) {
  const {
    redirectOnUnauthenticated = false,
    redirectPath = getLoginUrl(),
    showErrorToasts = true,
  } = options ?? {};

  const utils = trpc.useUtils();
  const sessionExpiredShownRef = useRef(false);

  const meQuery = trpc.auth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });

  const logoutMutation = trpc.auth.logout.useMutation({
    onSuccess: () => {
      utils.auth.me.setData(undefined, null);
    },
    onError: (error) => {
      if (showErrorToasts) {
        toast.error("Failed to logout. Please try again.");
      }
      console.error("Logout error:", error);
    },
  });

  const logout = useCallback(async () => {
    try {
      await logoutMutation.mutateAsync();
      if (showErrorToasts) {
        toast.success("Logged out successfully");
      }
    } catch (error: unknown) {
      if (
        error instanceof TRPCClientError &&
        error.data?.code === "UNAUTHORIZED"
      ) {
        return;
      }
      throw error;
    } finally {
      // Clear the Preview auto-login token mirrored into sessionStorage
      try {
        sessionStorage.removeItem("manus-cookie");
      } catch {}
      utils.auth.me.setData(undefined, null);
      await utils.auth.me.invalidate();
    }
  }, [logoutMutation, utils, showErrorToasts]);

  const state = useMemo(() => {
    localStorage.setItem(
      "manus-runtime-user-info",
      JSON.stringify(meQuery.data)
    );
    return {
      user: meQuery.data ?? null,
      loading: meQuery.isLoading || logoutMutation.isPending,
      error: meQuery.error ?? logoutMutation.error ?? null,
      isAuthenticated: Boolean(meQuery.data),
    };
  }, [
    meQuery.data,
    meQuery.error,
    meQuery.isLoading,
    logoutMutation.error,
    logoutMutation.isPending,
  ]);

  // Handle auth errors with toast notifications
  useEffect(() => {
    if (!showErrorToasts) return;
    if (!meQuery.error) return;

    if (meQuery.error instanceof TRPCClientError) {
      if (meQuery.error.data?.code === "UNAUTHORIZED") {
        // Session expired or user not authenticated
        if (!sessionExpiredShownRef.current) {
          sessionExpiredShownRef.current = true;
          toast.error("Your session has expired. Please log in again.");
        }
      } else {
        toast.error("Authentication error. Please try again.");
      }
    } else {
      toast.error("An error occurred. Please try again.");
    }
  }, [meQuery.error, showErrorToasts]);

  // Redirect on unauthenticated
  useEffect(() => {
    if (!redirectOnUnauthenticated) return;
    if (meQuery.isLoading || logoutMutation.isPending) return;
    if (state.user) {
      // Reset session expired flag when user is authenticated
      sessionExpiredShownRef.current = false;
      return;
    }
    if (typeof window === "undefined") return;
    if (window.location.pathname === redirectPath) return;

    window.location.href = redirectPath;
  }, [
    redirectOnUnauthenticated,
    redirectPath,
    logoutMutation.isPending,
    meQuery.isLoading,
    state.user,
  ]);

  return {
    ...state,
    refresh: () => meQuery.refetch(),
    logout,
  };
}
