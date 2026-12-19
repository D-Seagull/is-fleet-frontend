import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import type { Conversation } from "@/hooks/use-direct-messages";
import { bumpMyTruckByDriver } from "@/hooks/use-trucks";
import { useAuthStore } from "@/store/auth";

export interface DmUnreadSummary {
  total: number;
  items: Conversation[];
}

export const DM_UNREAD_QUERY_KEY = ["dm-unread-summary"] as const;

export function useDmUnreadSummary() {
  return useQuery<DmUnreadSummary>({
    queryKey: DM_UNREAD_QUERY_KEY,
    queryFn: async () => {
      const res = await api.get("/direct-messages/unread");
      return res.data;
    },
    // Cache is kept fresh by useDmUnreadSocketSync (new_direct_message /
    // messages_read). No fixed polling — long staleTime suppresses
    // automatic refetches on remount / window-focus.
    staleTime: 60_000,
  });
}

/** Global socket sync — invalidate DM unread summary on new DM or read events. */
export function useDmUnreadSocketSync() {
  const queryClient = useQueryClient();
  const meId = useAuthStore((s) => s.user?.id);
  useEffect(() => {
    const socket = getSocket();
    // A DM (text or file) with the driver of a truck without a trip lifts
    // that truck in My Trucks — its chat is this DM.
    const onNew = (p?: {
      senderId?: string;
      receiverId?: string;
      uploadedBy?: string;
      otherUserId?: string;
      createdAt?: string;
    }) => {
      void queryClient.invalidateQueries({ queryKey: DM_UNREAD_QUERY_KEY });
      const from = p?.senderId ?? p?.uploadedBy;
      const to = p?.receiverId ?? p?.otherUserId;
      if (!meId || !from || !to) return;
      const peer = from === meId ? to : to === meId ? from : null;
      if (peer) bumpMyTruckByDriver(queryClient, peer, p?.createdAt);
    };
    const onRead = () => {
      void queryClient.invalidateQueries({ queryKey: DM_UNREAD_QUERY_KEY });
    };
    socket.on("new_direct_message", onNew);
    // Attachments count toward unread too — invalidate on new documents so
    // the bell updates when a peer sends a file (not just a text message).
    socket.on("new_direct_document", onNew);
    socket.on("messages_read", onRead);
    return () => {
      socket.off("new_direct_message", onNew);
      socket.off("new_direct_document", onNew);
      socket.off("messages_read", onRead);
    };
  }, [queryClient, meId]);
}
