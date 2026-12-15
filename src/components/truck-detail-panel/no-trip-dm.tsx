"use client";

import { Folder, Info } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ConversationPane } from "@/components/conversation-pane";
import { useDmCacheSocketSync } from "@/hooks/use-dm-live";
import { formatDayMonth } from "./no-trip";
import { shortenTripTitle } from "./utils";

type LastTrip = { title: string; status: string; updatedAt: string };

/**
 * One line in the trip panel's place: "ⓘ Рейсу немає · Останній: A → B ·
 * доставлено 01.12". Never wraps — the tail is cut with an ellipsis, the
 * "no trip" label always stays.
 */
export function NoTripBar({
  lastTrip,
  attachmentsCount,
  onAttachmentsClick,
}: {
  lastTrip: LastTrip | null;
  attachmentsCount?: number;
  onAttachmentsClick?: () => void;
}) {
  const t = useTranslations("chat");
  const tPage = useTranslations("chatPage");
  const tStatus = useTranslations("common.tripStatus");
  const locale = useLocale();
  const tail = lastTrip
    ? t("noTripLast", {
        route: shortenTripTitle(lastTrip.title),
        status: lastTrip.status,
        statusLabel: tStatus(lastTrip.status).toLocaleLowerCase(locale),
        date: formatDayMonth(lastTrip.updatedAt),
      })
    : t("noTripDmDriver");
  return (
    <div className="shrink-0 rounded-[18px] border bg-card shadow-[0_1px_3px_rgba(16,24,40,0.06)] px-3 py-1.5 md:px-4 md:py-2.5 flex items-center gap-2 text-xs md:text-sm min-w-0">
      <Info className="h-3.5 w-3.5 md:h-4 md:w-4 shrink-0 text-muted-foreground" />
      <span className="shrink-0 font-semibold">{t("noTrip")}</span>
      <span className="truncate whitespace-nowrap text-muted-foreground min-w-0 flex-1">
        · {tail}
      </span>
      {onAttachmentsClick && (
        <button
          type="button"
          onClick={onAttachmentsClick}
          title={tPage("attachments")}
          className="shrink-0 flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors"
        >
          <Folder className="h-3.5 w-3.5" />
          {!!attachmentsCount && (
            <span className="text-[10px]">{attachmentsCount}</span>
          )}
        </button>
      )}
    </div>
  );
}

/**
 * The truck has no trip: its Chat tab is the personal conversation with the
 * driver — the same DM as on the Chats page, under the "no trip" line.
 */
export function NoTripDm({
  driverId,
  lastTrip,
}: {
  driverId: string;
  lastTrip: LastTrip | null;
}) {
  // The Chats page isn't mounted here: keep this DM's history live.
  useDmCacheSocketSync();
  return (
    <ConversationPane
      key={driverId}
      target={{ kind: "dm", userId: driverId }}
      className="flex-1 min-h-0"
      header={({ openAttachments, attachmentsCount }) => (
        <NoTripBar
          lastTrip={lastTrip}
          attachmentsCount={attachmentsCount}
          onAttachmentsClick={openAttachments}
        />
      )}
    />
  );
}
