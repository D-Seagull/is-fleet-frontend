import { useEffect } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { useAuthStore } from "@/store/auth";

/** Platform-wide settings the ADMIN sets in "App settings". Public. */
export type LogoTheme = "standard" | "christmas";

export interface AppSettings {
  logoTheme: LogoTheme;
}

export const APP_SETTINGS_KEY = ["app-settings"] as const;

/**
 * Public GET /app-settings — works on the login page too. Errors fall back to
 * defaults in the callers (a missing setting must never break the page).
 */
export function useAppSettings() {
  return useQuery<AppSettings>({
    queryKey: APP_SETTINGS_KEY,
    queryFn: async () => (await api.get("/app-settings")).data,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

/** `null` while the first read is in flight (so the logo doesn't flash). */
export function useLogoTheme(): LogoTheme | null {
  const { data, isPending, isError } = useAppSettings();
  if (isPending) return null;
  if (isError || !data) return "standard";
  return data.logoTheme;
}

export function useUpdateAppSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Partial<AppSettings>) =>
      (await api.patch<AppSettings>("/admin/app-settings", patch)).data,
    onSuccess: (data) => queryClient.setQueryData(APP_SETTINGS_KEY, data),
  });
}

/** An admin's change reaches every signed-in window without a reload. */
export function useAppSettingsSocketSync() {
  const queryClient = useQueryClient();
  const token = useAuthStore((s) => s.token);
  useEffect(() => {
    if (!token) return;
    const socket = getSocket();
    const onChanged = (data: AppSettings) =>
      queryClient.setQueryData(APP_SETTINGS_KEY, data);
    socket.on("app_settings:changed", onChanged);
    return () => {
      socket.off("app_settings:changed", onChanged);
    };
  }, [queryClient, token]);
}
