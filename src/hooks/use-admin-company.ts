import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { UserStatus } from "@/lib/status";

export type Role = "ADMIN" | "TEAMLEAD" | "MANAGER" | "DRIVER";

export interface AdminCompanyUser {
  id: string;
  firstName: string;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  role: Role;
  status: UserStatus;
  statusUntil: string | null;
  avatar: string | null;
  createdAt: string;
  /** True when the user has a live socket right now (real presence). */
  isOnline: boolean;
}

export interface AdminCompanyDetail {
  id: string;
  name: string;
  createdAt: string;
  isActive: boolean;
  logo: string | null;
  accountingEmail: string | null;
  hrEmail: string | null;
  directorEmail: string | null;
  inviteToken: string | null;
  inviteExpiry: string | null;
  counts: {
    usersTotal: number;
    usersByRole: { ADMIN: number; TEAMLEAD: number; MANAGER: number; DRIVER: number };
    onlineNow: { drivers: number; managers: number };
    trucks: { total: number; active: number };
    trips: { active: number; thisMonth: number };
    pushCoverage: { withToken: number; outOf: number };
  };
  users: AdminCompanyUser[];
}

export function useAdminCompany(id: string | undefined) {
  return useQuery<AdminCompanyDetail>({
    queryKey: ["admin", "company", id],
    queryFn: async () => (await api.get(`/admin/companies/${id}`)).data,
    enabled: !!id,
    refetchInterval: 30_000,
  });
}

export function useDeactivateCompany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      (await api.patch(`/admin/companies/${id}/deactivate`)).data,
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: ["admin", "company", id] });
      qc.invalidateQueries({ queryKey: ["companies"] });
      qc.invalidateQueries({ queryKey: ["admin", "stats"] });
    },
  });
}

export function useReactivateCompany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      (await api.patch(`/admin/companies/${id}/activate`)).data,
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: ["admin", "company", id] });
      qc.invalidateQueries({ queryKey: ["companies"] });
      qc.invalidateQueries({ queryKey: ["admin", "stats"] });
    },
  });
}

export function useResendCompanyInvite() {
  return useMutation({
    mutationFn: async ({ id, email }: { id: string; email: string }) =>
      (await api.post(`/admin/companies/${id}/resend-invite`, { email })).data,
  });
}

// ─── Hard delete (demo clean-up) ────────────────────────────────────────────

export type PurgeGate = "ownCompany" | "active" | "systemUser" | "hasAdmin";

export interface CompanyDeletePreview {
  company: { id: string; name: string; isActive: boolean };
  /** Reasons the delete is refused right now. */
  gates: PurgeGate[];
  /** Other companies' records pointing at this company's users (blocks it). */
  crossLinks: Record<string, number>;
  /** DMs with people of other companies that go too. */
  crossCompanyDms: number;
  /** Rows per table from the dry run (or a rough estimate when blocked). */
  counts: Record<string, number>;
  files: number;
  dryRunError: string | null;
  canDelete: boolean;
}

/**
 * Runs the server-side dry run (a real delete, rolled back) — only fetch it
 * while the confirm dialog is open. Own key root on purpose: the presence
 * patcher rewrites every ["admin","company",…] entry.
 */
export function useCompanyDeletePreview(id: string | undefined, enabled: boolean) {
  return useQuery<CompanyDeletePreview>({
    queryKey: ["admin", "company-delete-preview", id],
    queryFn: async () =>
      (await api.get(`/admin/companies/${id}/delete-preview`)).data,
    enabled: !!id && enabled,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}

export function useHardDeleteCompany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, confirmName }: { id: string; confirmName: string }) =>
      (
        await api.post<{
          deleted: true;
          counts: Record<string, number>;
          files: number;
          filesFailed: number;
        }>(`/admin/companies/${id}/hard-delete`, { confirmName })
      ).data,
    onSuccess: (_data, { id }) => {
      qc.invalidateQueries({ queryKey: ["companies"] });
      // Refresh admin lists/stats, but not the gone company's own detail or
      // preview — those would refetch into a 404 before the page navigates.
      qc.invalidateQueries({
        queryKey: ["admin"],
        predicate: (q) =>
          q.queryKey[1] !== "company-delete-preview" &&
          !(q.queryKey[1] === "company" && q.queryKey[2] === id),
      });
    },
  });
}

// ─── Hard delete of one person (test accounts) ──────────────────────────────

export type UserPurgeGate = "self" | "systemUser" | "admin";

export interface UserDeletePreview {
  user: {
    id: string;
    name: string;
    role: Role;
    company: { id: string; name: string } | null;
  };
  gates: UserPurgeGate[];
  /** Rows per table from the server dry run. */
  counts: Record<string, number>;
  files: number;
  dryRunError: string | null;
  canDelete: boolean;
}

/** Server dry run of the delete — fetch only while the dialog is open. */
export function useUserDeletePreview(id: string | undefined, enabled: boolean) {
  return useQuery<UserDeletePreview>({
    queryKey: ["admin", "user-delete-preview", id],
    queryFn: async () =>
      (await api.get(`/admin/users/${id}/delete-preview`)).data,
    enabled: !!id && enabled,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}

export function useHardDeleteUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, confirmName }: { id: string; confirmName: string }) =>
      (
        await api.post<{
          deleted: true;
          counts: Record<string, number>;
          files: number;
          filesFailed: number;
        }>(`/admin/users/${id}/hard-delete`, { confirmName })
      ).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["companies"] });
      // The company stays — refresh its detail, usage, trucks and admin stats,
      // but not the gone person's preview (it would refetch into a 404).
      qc.invalidateQueries({
        queryKey: ["admin"],
        predicate: (q) => q.queryKey[1] !== "user-delete-preview",
      });
    },
  });
}
