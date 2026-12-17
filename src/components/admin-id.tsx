"use client";

import { CopyText } from "@/components/copy-text";

/**
 * A record's UUID for the admin (support / debugging): a short monospace chip
 * (first 8 chars), the full id on hover, a click copies the full id. CopyText
 * stops the click, so it never opens the row it sits in.
 */
export function AdminId({ id }: { id: string }) {
  return (
    <CopyText
      value={id}
      className="px-1 font-mono text-xs text-muted-foreground tabular-nums"
    >
      <span title={id}>{id.slice(0, 8)}</span>
    </CopyText>
  );
}
