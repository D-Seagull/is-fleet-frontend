import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { useUnreadSummary } from "@/hooks/use-unread";
import { useDmUnreadSummary } from "@/hooks/use-dm-unread";
import { columnForStatus, type Board, type BoardScope } from "@/lib/planner";
import type { TripStatus } from "@/hooks/use-trips";

/**
 * Under the "trucks" key on purpose: the app-wide syncs already invalidate
 * ["trucks"] on every trip change (`tripUpdated`) and truck move
 * (`truckChanged`), so the board follows statuses live with no extra wiring.
 */
export const plannerBoardKey = (scope: BoardScope) => ["trucks", "planner", scope] as const;

export function usePlannerBoard(scope: BoardScope) {
  const query = useQuery<Board>({
    queryKey: plannerBoardKey(scope),
    queryFn: async () => {
      const res = await api.get("/planner/board", { params: { scope } });
      return res.data;
    },
    // Late flags depend on the clock: refresh now and then even when quiet.
    refetchInterval: 60_000,
  });

  // New chat messages move the unread summaries (kept live by their own
  // socket syncs); follow them so a card's last message changes too. One
  // refetch per burst of messages.
  const queryClient = useQueryClient();
  const { dataUpdatedAt: unreadAt } = useUnreadSummary();
  const { dataUpdatedAt: dmAt } = useDmUnreadSummary();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void queryClient.invalidateQueries({ queryKey: ["trucks", "planner"] });
    }, 1500);
    return () => clearTimeout(timer);
  }, [unreadAt, dmAt, queryClient]);

  return query;
}

/**
 * A card dropped on another column: the current trip's status, set by the
 * manager (PATCH /trips/:id/status). The card moves at once and comes back
 * if the server says no; the board refetches after either way.
 */
export function useBoardStatusMove(scope: BoardScope) {
  const queryClient = useQueryClient();
  const key = plannerBoardKey(scope);
  return useMutation({
    mutationFn: async ({ tripId, status }: { truckId: string; tripId: string; status: TripStatus }) => {
      const res = await api.patch(`/trips/${tripId}/status`, { status });
      return res.data;
    },
    onMutate: async ({ truckId, status }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const prev = queryClient.getQueryData<Board>(key);
      queryClient.setQueryData<Board>(key, (old) =>
        old && {
          ...old,
          trucks: old.trucks.map((t) =>
            t.id === truckId && t.trip
              ? { ...t, column: columnForStatus(status), trip: { ...t.trip, status } }
              : t,
          ),
        },
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(key, ctx.prev);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["trucks"] });
      void queryClient.invalidateQueries({ queryKey: ["trips"] });
      void queryClient.invalidateQueries({ queryKey: ["trips-by-truck"] });
    },
  });
}
