import { useCallback } from "react";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { create } from "zustand";

/** Grows each time the page has to start over; the layout keys the page by it. */
export const usePageVersion = create<{ version: number }>(() => ({ version: 0 }));

/**
 * The frame around the page (menu, bell) and the map: refetched in place, so
 * that they don't blink.
 */
const FRAME = new Set<unknown>([
  "trucks-my",
  "unread-summary",
  "dm-unread-summary",
  "group-unread-summary",
  "map-source",
  "app-settings",
]);
export const isFrame = (key: QueryKey) => FRAME.has(key[0]);

/**
 * The page as after a reload, without one: nothing cached, every component
 * new, so rights to chats are read from the server again. A real reload would
 * also throw the map away, and Google bills each new one.
 */
export function useFreshPage() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    usePageVersion.setState((s) => ({ version: s.version + 1 }));
    void queryClient.resetQueries({ predicate: (q) => !isFrame(q.queryKey) });
    void queryClient.invalidateQueries({ predicate: (q) => isFrame(q.queryKey) });
  }, [queryClient]);
}
