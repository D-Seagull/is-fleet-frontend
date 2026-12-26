"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFindAddress, type FoundPlace } from "@/hooks/use-road-places";

/** An address, a postcode, coordinates or a Google Maps link → a place picked from the matches. */
export function AddressSearch({
  label,
  initial = "",
  onPick,
}: {
  label: string;
  initial?: string;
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
      className="flex flex-col gap-1.5"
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
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </label>
      <div className="flex gap-1.5">
        <Input
          id={id}
          className="h-8"
          value={text}
          maxLength={2000}
          placeholder={t("addressPlaceholder")}
          onChange={(e) => {
            setText(e.target.value);
            setFound([]);
          }}
        />
        <Button type="submit" size="icon" variant="outline" className="size-8 shrink-0" aria-label={t("find")}>
          {find.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Search className="h-4 w-4" aria-hidden="true" />
          )}
        </Button>
      </div>
      {found.length > 0 && (
        <ul className="overflow-hidden rounded-md border">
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
