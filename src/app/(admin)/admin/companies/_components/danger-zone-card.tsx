"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  useCompanyDeletePreview,
  useHardDeleteCompany,
  type CompanyDeletePreview,
} from "@/hooks/use-admin-company";

/**
 * Permanent removal of a (demo) company. Only for a deactivated company; the
 * dialog runs a server-side dry run first and asks for the exact name.
 */
export function DangerZoneCard({
  companyId,
  name,
  isActive,
}: {
  companyId: string;
  name: string;
  isActive: boolean;
}) {
  const t = useTranslations("admin.detail.danger");
  const [open, setOpen] = useState(false);

  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base text-destructive">
          <AlertTriangle className="h-4 w-4" />
          {t("title")}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">{t("body")}</p>
        <div className="flex flex-col items-end gap-1">
          <Button
            variant="destructive"
            size="sm"
            disabled={isActive}
            onClick={() => setOpen(true)}
          >
            <Trash2 className="mr-2 h-4 w-4" />
            {t("button")}
          </Button>
          {isActive && (
            <span className="text-xs text-muted-foreground">
              {t("needDeactivate")}
            </span>
          )}
        </div>
      </CardContent>

      {open && (
        <ConfirmDialog
          companyId={companyId}
          name={name}
          onClose={() => setOpen(false)}
        />
      )}
    </Card>
  );
}

function ConfirmDialog({
  companyId,
  name,
  onClose,
}: {
  companyId: string;
  name: string;
  onClose: () => void;
}) {
  const t = useTranslations("admin.detail.danger");
  const tActions = useTranslations("common.actions");
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const preview = useCompanyDeletePreview(companyId, true);
  const del = useHardDeleteCompany();
  const p = preview.data;
  const nameOk = typed.trim() === name.trim();

  const submit = async () => {
    try {
      const res = await del.mutateAsync({ id: companyId, confirmName: typed });
      toast.success(t("deleted", { name }));
      if (res.filesFailed > 0) {
        toast.warning(t("filesFailed", { n: res.filesFailed }));
      }
      router.replace("/admin/companies");
    } catch (err) {
      toast.error(apiErrorMessage(err, t("error")));
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !del.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-destructive">
            {t("dialogTitle", { name })}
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
            <label htmlFor="confirm-name" className="text-sm">
              {t.rich("confirmPrompt", {
                name,
                b: (chunks) => <span className="font-semibold">{chunks}</span>,
              })}
            </label>
            <Input
              id="confirm-name"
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

function PreviewBody({ p }: { p: CompanyDeletePreview }) {
  const t = useTranslations("admin.detail.danger");
  const c = p.counts;
  const sum = (...k: string[]) => k.reduce((s, key) => s + (c[key] ?? 0), 0);
  const rows: { label: string; value: number }[] = [
    { label: t("count.users"), value: sum("users") },
    { label: t("count.trucks"), value: sum("trucks") },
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
  ];
  const crossTotal = Object.values(p.crossLinks).reduce((s, n) => s + n, 0);

  return (
    <div className="flex flex-col gap-3">
      {p.gates.length > 0 && (
        <ul className="list-disc space-y-1 rounded-md border border-destructive/40 bg-destructive/5 py-2 pl-6 pr-3 text-sm text-destructive">
          {p.gates.map((g) => (
            <li key={g}>{t(`gate.${g}`)}</li>
          ))}
        </ul>
      )}

      {crossTotal > 0 && (
        <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          {t("crossLinks", { n: crossTotal })}
          <div className="mt-1 font-mono text-xs opacity-80">
            {Object.entries(p.crossLinks)
              .map(([k, n]) => `${k}: ${n}`)
              .join(" · ")}
          </div>
        </div>
      )}

      {p.dryRunError && (
        <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          {t("dryRunFailed")}
          <div className="mt-1 break-all font-mono text-xs opacity-80">
            {p.dryRunError}
          </div>
        </div>
      )}

      <div>
        <div className="mb-1.5 text-xs text-muted-foreground">
          {p.canDelete ? t("willDelete") : t("estimate")}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {rows.map((r) => (
            <div key={r.label} className="rounded-md border px-3 py-2">
              <div className="text-xs text-muted-foreground">{r.label}</div>
              <div className="text-lg font-semibold tabular-nums">{r.value}</div>
            </div>
          ))}
          {p.canDelete && (
            <div className="rounded-md border px-3 py-2">
              <div className="text-xs text-muted-foreground">
                {t("count.files")}
              </div>
              <div className="text-lg font-semibold tabular-nums">{p.files}</div>
            </div>
          )}
        </div>
      </div>

      {p.crossCompanyDms > 0 && (
        <p className="text-sm text-amber-600 dark:text-amber-400">
          {t("crossDms", { n: p.crossCompanyDms })}
        </p>
      )}
    </div>
  );
}
