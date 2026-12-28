"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFindAddress, type FoundPlace } from "@/hooks/use-road-places";

/** An address, a postcode, coordinates or a Google Maps link → a place picked from the matches. */
export function AddressSearch({
  label,
  initial = "",
  bar = false,
  onPick,
}: {
  label: string;
  initial?: string;
  /** In a toolbar: one line, what was found opens under it. */
  bar?: boolean;
  onPick: (p: FoundPlace) => void;
}) {
  const t = useTranslations("planner.map");
  const id = useId();
  const [text, setText] = useState(initial);
  const [found, setFound] = useState<FoundPlace[]>([]);
  const find = useFindAddress();

  const pick = (p: FoundPlace) => {
    setText("");
    setFound([]);
    onPick(p);
  };

  return (
    <form
      className={cn("flex flex-col gap-1.5", bar && "relative")}
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim().length < 2 || find.isPending) return;
        find.mutate(text.trim(), {
          onSuccess: (list) => {
            if (list.length === 1) return pick(list[0]);
            setFound(list);
            if (!list.length) toast.error(t("addressNotFound"));
          },
          onError: () => toast.error(t("addressNotFound")),
        });
      }}
    >
      <label htmlFor={id} className={bar ? "sr-only" : "text-xs text-muted-foreground"}>
        {label}
      </label>
      <div className={cn("flex", !bar && "gap-1.5")}>
        <Input
          id={id}
          className={cn("h-8", bar && "border-0 bg-transparent shadow-none dark:bg-transparent")}
          value={text}
          maxLength={2000}
          placeholder={t("addressPlaceholder")}
          onChange={(e) => {
            setText(e.target.value);
            setFound([]);
          }}
        />
        <Button type="submit" size="icon" variant={bar ? "ghost" : "outline"} className="size-8 shrink-0" aria-label={t("find")}>
          {find.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Search className="h-4 w-4" aria-hidden="true" />
          )}
        </Button>
      </div>
      {found.length > 0 && (
        <ul
          className={cn(
            "overflow-hidden rounded-md border",
            bar && "absolute inset-x-0 top-full z-10 mt-2 max-h-64 overflow-y-auto bg-popover shadow-lg",
          )}
        >
          {found.map((p) => (
            <li key={`${p.at}`} className="border-b last:border-b-0">
              <button type="button" className="w-full px-2 py-1.5 text-left text-sm hover:bg-accent" onClick={() => pick(p)}>
                {p.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
