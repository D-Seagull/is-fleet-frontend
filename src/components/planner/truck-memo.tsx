"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { StickyNote } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useSaveTruckMemo, useTruckMemo } from "@/hooks/use-planner";

const MAX_LENGTH = 4000;

/**
 * "Нотатка для себе" in the day plan: my private note about the truck for that
 * day, shown on it in the calendar, never part of the driver's message. Saved by
 * the button, on leaving the field and when the panel closes.
 */
export function TruckMemo({ truckId, date }: { truckId: string; date: string }) {
  const t = useTranslations("planner.memo");
  const tActions = useTranslations("common.actions");
  const { data: saved = "", isLoading } = useTruckMemo(truckId, date);
  // What I typed; null = untouched, the saved text shows.
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? saved;
  const [dirty, setDirty] = useState(false);
  const { mutate, isPending, isError, isSuccess } = useSaveTruckMemo(truckId, date);
  // The text not sent yet; the panel may close before it is saved.
  const unsent = useRef<string | null>(null);
  const flush = useRef(() => {});
  useEffect(() => {
    flush.current = () => {
      if (unsent.current === null) return;
      const content = unsent.current;
      unsent.current = null;
      mutate(content);
    };
  }, [mutate]);
  useEffect(() => () => flush.current(), []);

  const save = () => {
    // A failed save is tried again too.
    if (isError && unsent.current === null) unsent.current = text;
    flush.current();
    setDirty(false);
  };

  return (
    <section className="flex flex-col gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
      <div className="flex items-center gap-1.5 text-xs">
        <StickyNote className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        <label htmlFor="truck-memo" className="font-semibold">
          {t("title")}
        </label>
        <span className="truncate text-muted-foreground">· {t("hint")}</span>
        <span
          role="status"
          className={cn("ml-auto shrink-0 text-muted-foreground", isError && "font-medium text-destructive")}
        >
          {isPending ? t("saving") : isError ? t("failed") : isSuccess && !dirty ? t("saved") : ""}
        </span>
      </div>
      <Textarea
        id="truck-memo"
        value={text}
        disabled={isLoading}
        maxLength={MAX_LENGTH}
        rows={1}
        onChange={(e) => {
          setTyped(e.target.value);
          unsent.current = e.target.value;
          setDirty(true);
        }}
        onBlur={save}
        placeholder={t("placeholder")}
        // Grows with the text up to a point, then scrolls.
        className="max-h-48 min-h-9 bg-background py-1.5"
      />
      <Button
        type="button"
        size="sm"
        className="self-end"
        onClick={save}
        disabled={isPending || (!dirty && !isError)}
      >
        {tActions("save")}
      </Button>
    </section>
  );
}

/** A note on its calendar day: the text, or (`iconOnly`) just the icon; all of it on hover. */
export function MemoMark({ memo, iconOnly = false, className }: { memo: string; iconOnly?: boolean; className?: string }) {
  const t = useTranslations("planner.memo");
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            "flex min-w-0 items-start gap-1 rounded bg-amber-100 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200",
            iconOnly ? "p-0.5" : "px-1 py-0.5",
            className,
          )}
          // Touch: the first tap shows the text instead of opening the plan.
          onPointerDown={(e) => e.pointerType === "touch" && e.stopPropagation()}
        >
          <StickyNote className={cn("shrink-0", iconOnly ? "h-3 w-3" : "mt-0.5 h-3 w-3")} aria-hidden="true" />
          <span className={iconOnly ? "sr-only" : "line-clamp-2 min-w-0 break-words"}>{memo}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-72">
        <span className="block font-semibold">{t("title")}</span>
        <span className="line-clamp-[12] whitespace-pre-line break-words">{memo}</span>
      </TooltipContent>
    </Tooltip>
  );
}
