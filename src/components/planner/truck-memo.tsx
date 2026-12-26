"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { StickyNote } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useSaveTruckMemo } from "@/hooks/use-planner";

const MAX_LENGTH = 4000;

/**
 * "Нотатка для себе" on top of the day plan: my private note about the truck,
 * the same on every day and never part of the driver's message. Saved by
 * the button, on leaving the field and when the panel closes.
 */
export function TruckMemo({ truckId, memo }: { truckId: string; memo: string }) {
  const t = useTranslations("planner.memo");
  const tActions = useTranslations("common.actions");
  const [text, setText] = useState(memo);
  const [dirty, setDirty] = useState(false);
  const { mutate, isPending, isError, isSuccess } = useSaveTruckMemo(truckId);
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
        maxLength={MAX_LENGTH}
        rows={1}
        onChange={(e) => {
          setText(e.target.value);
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

/** The note's icon by a truck on the calendar: lit when there is one, its text on hover. */
export function MemoButton({
  memo,
  onOpen,
  className,
}: {
  memo: string | null | undefined;
  onOpen?: () => void;
  className?: string;
}) {
  const t = useTranslations("planner.memo");
  if (!onOpen) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      title={memo || t("title")}
      aria-label={memo ? `${t("title")}: ${memo}` : t("title")}
      className={cn(
        "shrink-0 rounded p-1 transition-colors hover:bg-accent",
        memo ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground/40 hover:text-foreground",
        className,
      )}
    >
      <StickyNote className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
}
