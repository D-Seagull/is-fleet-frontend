"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { isAxiosError } from "axios";
import { KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api } from "@/lib/api";
import { PASSWORD_MIN_LENGTH } from "@/lib/password-policy";

/**
 * Change the password while signed in. The server checks the current one and
 * ends every OTHER session (this browser's refresh cookie keeps it alive).
 */
export function ChangePasswordCard() {
  const t = useTranslations("account.password");
  const tValid = useTranslations("common.validation");
  const tCommon = useTranslations("common.actions");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [open, setOpen] = useState(false);

  const close = () => {
    setOpen(false);
    setCurrent("");
    setNext("");
    setConfirm("");
    setError("");
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setDone(false);
    if (next.length < PASSWORD_MIN_LENGTH) {
      setError(tValid("passwordShort"));
      return;
    }
    if (next !== confirm) {
      setError(tValid("passwordMismatch"));
      return;
    }
    setBusy(true);
    try {
      await api.post("/auth/change-password", {
        currentPassword: current,
        newPassword: next,
      });
      close();
      setDone(true);
    } catch (err) {
      let msg: string | undefined;
      if (isAxiosError(err)) {
        const data = err.response?.data as
          | { message?: string | string[] }
          | undefined;
        msg = Array.isArray(data?.message) ? data?.message?.[0] : data?.message;
      }
      setError(msg ?? t("errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5" />
          <CardTitle>{t("title")}</CardTitle>
        </div>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent>
        {open ? (
          <form onSubmit={onSubmit} className="grid gap-4 max-w-md">
            <div className="flex flex-col gap-2">
              <Label htmlFor="currentPassword">{t("current")}</Label>
              <Input
                id="currentPassword"
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="newPassword">{t("new")}</Label>
              <Input
                id="newPassword"
                type="password"
                autoComplete="new-password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="confirmPassword">{t("confirm")}</Label>
              <Input
                id="confirmPassword"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex flex-wrap items-center gap-4">
              <Button type="submit" disabled={busy || !current || !next}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("submit")}
              </Button>
              <Button type="button" variant="ghost" onClick={close}>
                {tCommon("cancel")}
              </Button>
              <Link
                href="/forgot-password"
                className="text-sm text-muted-foreground hover:text-foreground hover:underline"
              >
                {t("forgot")}
              </Link>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            {done && <p className="text-sm text-emerald-600">{t("success")}</p>}
            <Button type="button" onClick={() => { setDone(false); setOpen(true); }}>
              {t("submit")}
            </Button>
            <Link
              href="/forgot-password"
              className="text-sm text-muted-foreground hover:text-foreground hover:underline"
            >
              {t("forgot")}
            </Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
