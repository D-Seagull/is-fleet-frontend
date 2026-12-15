"use client";

import { useCallback, useEffect } from "react";
import { useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { getSocket } from "@/lib/socket";
import { useAuthStore } from "@/store/auth";
import {
  appendInfiniteMessage,
  patchInfiniteMessage,
} from "@/lib/infinite-messages";
import type { Conversation, DirectMessage } from "@/hooks/use-direct-messages";

/**
 * Marks the DM with `userId` read: tells the server (✓✓ for the sender) and
 * zeroes the peer's unread badge at once.
 */
export function useMarkDmRead() {
  const queryClient = useQueryClient();
  return useCallback(
    (userId: string) => {
      getSocket().emit("mark_as_read", { senderId: userId });
      // useConversations is disabled on /chat while chat-init owns the cache,
      // so an invalidate on ["conversations"] alone wouldn't refetch and the
      // unread badge would linger until the next chat-init hydrate. Patch
      // the peer's row to 0 optimistically for an instant repaint, then
      // invalidate chat-init so the next fresh fetch matches server state.
      queryClient.setQueryData<Conversation[]>(["conversations"], (prev) =>
        prev
          ? prev.map((c) =>
              c.user.id === userId ? { ...c, unreadCount: 0 } : c,
            )
          : prev,
      );
      queryClient.invalidateQueries({ queryKey: ["chat-init"] });
      queryClient.invalidateQueries({ queryKey: ["dm-unread-summary"] });
    },
    [queryClient],
  );
}

/**
 * Keeps cached DM histories live: new messages, read receipts, deletes and
 * edits. Mount it ONCE per screen that shows DMs (the Chats page, the truck
 * panel's driver DM) — two mounts would refetch on every read receipt twice.
 */
export function useDmCacheSocketSync() {
  const queryClient = useQueryClient();
  const meId = useAuthStore((s) => s.user?.id);

  useEffect(() => {
    const socket = getSocket();
    const onNewDirect = (message: DirectMessage) => {
      const otherUserId =
        message.senderId === meId ? message.receiverId : message.senderId;
      queryClient.setQueryData<InfiniteData<DirectMessage[]>>(
        ["messages", otherUserId],
        (prev) => appendInfiniteMessage(prev, message),
      );
    };
    const onMessagesRead = ({ readBy }: { readBy: string }) => {
      queryClient.invalidateQueries({ queryKey: ["messages", readBy] });
      queryClient.invalidateQueries({
        queryKey: ["conversation-documents", readBy],
      });
    };
    // Patch a single DM cache slot scoped to the (current user, peer) pair.
    // Delete / edit events carry senderId + receiverId, so the exact
    // ["messages", peerId] key is targeted instead of every cached DM.
    const patchDm = (
      payload: { id: string; senderId: string; receiverId: string },
      mutator: (msg: DirectMessage) => DirectMessage,
    ) => {
      const peerId =
        payload.senderId === meId ? payload.receiverId : payload.senderId;
      queryClient.setQueryData<InfiniteData<DirectMessage[]>>(
        ["messages", peerId],
        (prev) => patchInfiniteMessage(prev, payload.id, mutator),
      );
    };
    const onDmDeleted = (payload: {
      id: string;
      senderId: string;
      receiverId: string;
    }) => {
      patchDm(payload, (m) => ({
        ...m,
        content: "",
        deletedAt: new Date().toISOString(),
      }));
    };
    const onDmEdited = (updated: DirectMessage) => {
      patchDm(
        {
          id: updated.id,
          senderId: updated.senderId,
          receiverId: updated.receiverId,
        },
        (m) => ({ ...m, ...updated }),
      );
    };
    socket.on("new_direct_message", onNewDirect);
    socket.on("messages_read", onMessagesRead);
    socket.on("dm_message_deleted", onDmDeleted);
    socket.on("dm_message_edited", onDmEdited);
    return () => {
      // Pass the specific callback — socket.off(event) alone would wipe the
      // global listeners (sound, unread badges) too.
      socket.off("new_direct_message", onNewDirect);
      socket.off("messages_read", onMessagesRead);
      socket.off("dm_message_deleted", onDmDeleted);
      socket.off("dm_message_edited", onDmEdited);
    };
  }, [meId, queryClient]);
}
