"use client";

import { useMemo } from "react";
import { linkify } from "@/lib/linkify";
import { externalLinkClick } from "@/lib/open-external";
import { cn } from "@/lib/utils";

interface Props {
  text: string;
  /** Own bubble has a coloured (primary) background — links must stay readable. */
  onPrimary?: boolean;
}

/**
 * Renders message text with http(s)/www/domain/e-mail links as real anchors.
 * In the desktop shell `target="_blank"` does nothing, so the click goes
 * through externalLinkClick (page navigation → system browser).
 */
export function LinkifiedText({ text, onPrimary = false }: Props) {
  const segments = useMemo(() => linkify(text), [text]);
  return (
    <>
      {segments.map((seg, i) =>
        seg.type === "text" ? (
          seg.text
        ) : (
          <a
            key={i}
            href={seg.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              e.stopPropagation();
              externalLinkClick(e, seg.href);
            }}
            className={cn(
              "underline underline-offset-2 break-all cursor-pointer",
              onPrimary
                ? "text-primary-foreground decoration-primary-foreground/60 hover:decoration-primary-foreground"
                : "text-primary decoration-primary/50 hover:decoration-primary",
            )}
          >
            {seg.text}
          </a>
        ),
      )}
    </>
  );
}
