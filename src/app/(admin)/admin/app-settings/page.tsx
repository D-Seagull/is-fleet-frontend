"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, Loader2, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  useAppSettings,
  useUpdateAppSettings,
  type LogoTheme,
} from "@/hooks/use-app-settings";

const LOGO_OPTIONS: { value: LogoTheme; light: string; dark: string }[] = [
  { value: "standard", light: "/logo-dark.svg", dark: "/logo-light.svg" },
  {
    value: "christmas",
    light: "/NY/logo-ny.webp",
    dark: "/NY/logo-ny-on-dark.webp",
  },
];

/** Platform-wide settings — they apply to every company and every user. */
export default function AppSettingsPage() {
  const t = useTranslations("admin.appSettings");
  const { data, isLoading } = useAppSettings();
  const update = useUpdateAppSettings();
  const current = data?.logoTheme ?? "standard";

  const pick = (value: LogoTheme) => {
    if (value === current || update.isPending) return;
    update.mutate(
      { logoTheme: value },
      {
        onSuccess: () => toast.success(t("saved")),
        onError: () => toast.error(t("saveFailed")),
      },
    );
  };

  return (
    <div className="w-full max-w-3xl p-6">
      <div className="mb-1 flex items-center gap-2">
        <SlidersHorizontal className="h-5 w-5 text-primary" />
        <h1 className="text-xl font-semibold">{t("title")}</h1>
      </div>
      <p className="mb-6 text-sm text-muted-foreground">{t("subtitle")}</p>

      <section className="rounded-lg border bg-card p-5">
        <h2 className="font-medium">{t("logo.title")}</h2>
        <p className="mb-4 text-sm text-muted-foreground">{t("logo.hint")}</p>

        {isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : (
          <div
            role="radiogroup"
            aria-label={t("logo.title")}
            className="grid gap-3 sm:grid-cols-2"
          >
            {LOGO_OPTIONS.map((opt) => {
              const selected = opt.value === current;
              const saving = update.isPending && update.variables?.logoTheme === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={update.isPending}
                  onClick={() => pick(opt.value)}
                  className={cn(
                    "flex flex-col gap-3 rounded-lg border p-3 text-left transition-colors",
                    "hover:bg-accent disabled:cursor-wait",
                    selected && "border-primary ring-1 ring-primary",
                  )}
                >
                  <div className="flex h-20 items-center justify-center rounded-md bg-white px-4">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={opt.light} alt="" className="h-8 w-auto max-w-full object-contain" />
                  </div>
                  <div className="flex h-20 items-center justify-center rounded-md bg-slate-900 px-4">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={opt.dark} alt="" className="h-8 w-auto max-w-full object-contain" />
                  </div>
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <span
                      className={cn(
                        "flex h-4 w-4 items-center justify-center rounded-full border",
                        selected && "border-primary bg-primary text-primary-foreground",
                      )}
                    >
                      {selected && <Check className="h-3 w-3" />}
                    </span>
                    {t(`logo.${opt.value}`)}
                    {saving && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
