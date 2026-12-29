"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { apiErrorMessage } from "@/lib/api-error";
import {
  useHardDeleteUser,
  useUserDeletePreview,
  type UserDeletePreview,
} from "@/hooks/use-admin-company";

/**
 * Row action: permanently delete one (test) person with everything hanging on
 * them. The dialog shows the server dry run and asks for the exact name.
 */
export function UserDeleteButton({ userId }: { userId: string }) {
  const t = useTranslations("admin.detail.userDelete");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7 text-muted-foreground hover:text-destructive"
        title={t("button")}
        aria-label={t("button")}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <Trash2 className="h-4 w-4" />
      </Button>
      {open && <ConfirmDialog userId={userId} onClose={() => setOpen(false)} />}
    </>
  );
}

function ConfirmDialog({
  userId,
  onClose,
}: {
  userId: string;
  onClose: () => void;
}) {
  const t = useTranslations("admin.detail.userDelete");
  const tActions = useTranslations("common.actions");
  const [typed, setTyped] = useState("");
  const preview = useUserDeletePreview(userId, true);
  const del = useHardDeleteUser();
  const p = preview.data;
  const name = p?.user.name ?? "";
  const nameOk = !!name && typed.trim() === name.trim();

  const submit = async () => {
    try {
      const res = await del.mutateAsync({ id: userId, confirmName: typed });
      toast.success(t("deleted", { name }));
      if (res.filesFailed > 0) {
        toast.warning(t("filesFailed", { n: res.filesFailed }));
      }
      onClose();
    } catch (err) {
      toast.error(apiErrorMessage(err, t("error")));
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !del.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg" onClick={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle className="text-destructive">
            {p ? t("dialogTitle", { name }) : t("button")}
          </DialogTitle>
          <DialogDescription>{t("dialogBody")}</DialogDescription>
        </DialogHeader>

        {preview.isLoading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("checking")}
          </div>
        ) : preview.isError || !p ? (
          <p className="py-4 text-sm text-destructive">
            {apiErrorMessage(preview.error, t("error"))}
          </p>
        ) : (
          <PreviewBody p={p} />
        )}

        {p?.canDelete && (
          <div className="flex flex-col gap-2">
            <label htmlFor="confirm-user-name" className="text-sm">
              {t.rich("confirmPrompt", {
                name,
                b: (chunks) => <span className="font-semibold">{chunks}</span>,
              })}
            </label>
            <Input
              id="confirm-user-name"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              disabled={del.isPending}
            />
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={del.isPending}>
            {tActions("cancel")}
          </Button>
          <Button
            variant="destructive"
            onClick={submit}
            disabled={!p?.canDelete || !nameOk || del.isPending}
          >
            {del.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PreviewBody({ p }: { p: UserDeletePreview }) {
  const t = useTranslations("admin.detail.userDelete");
  const tRoles = useTranslations("common.roles");
  const c = p.counts;
  const sum = (...k: string[]) => k.reduce((s, key) => s + (c[key] ?? 0), 0);
  const rows = [
    { label: t("count.trips"), value: sum("trips") },
    { label: t("count.groups"), value: sum("groups") },
    {
      label: t("count.messages"),
      value: sum("tripMessages", "directMessages", "groupMessages"),
    },
    {
      label: t("count.documents"),
      value: sum("tripDocuments", "directDocuments", "groupDocuments"),
    },
    { label: t("count.alarms"), value: sum("alarms") },
    { label: t("count.files"), value: p.files },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="text-sm text-muted-foreground">
        {tRoles(p.user.role)}
        {p.user.company ? ` · ${p.user.company.name}` : ""}
      </div>

      {p.gates.length > 0 && (
        <ul className="list-disc space-y-1 rounded-md border border-destructive/40 bg-destructive/5 py-2 pl-6 pr-3 text-sm text-destructive">
          {p.gates.map((g) => (
            <li key={g}>{t(`gate.${g}`)}</li>
          ))}
        </ul>
      )}

      {p.dryRunError && (
        <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          {t("dryRunFailed")}
          <div className="mt-1 break-all font-mono text-xs opacity-80">
            {p.dryRunError}
          </div>
        </div>
      )}

      {p.canDelete && (
        <div>
          <div className="mb-1.5 text-xs text-muted-foreground">
            {t("willDelete")}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {rows.map((r) => (
              <div key={r.label} className="rounded-md border px-3 py-2">
                <div className="text-xs text-muted-foreground">{r.label}</div>
                <div className="text-lg font-semibold tabular-nums">
                  {r.value}
                </div>
              </div>
            ))}
          </div>
          {sum("trips", "groups") > 0 && (
            <p className="mt-2 text-sm text-amber-600 dark:text-amber-400">
              {t("wholeWarning")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
