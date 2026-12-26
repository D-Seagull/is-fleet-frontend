import type { Manager } from "@/hooks/use-managers";
import { fullName } from "@/lib/format";
import type { BoardTruck } from "@/lib/planner";

/** Whose trucks the planner shows; `managerId` = one person of the scope. */
export interface PlannerPick {
  scope: "my" | "team" | "all";
  managerId: string | null;
}

/** The managers a teamlead leads. */
export const teamOf = (managers: Manager[], leadId: string | undefined) =>
  managers.filter((m) => !!leadId && m.teamleadId === leadId);

/** The company's trucks cut down to a pick (same rule as the server's scope). */
export function trucksInPick(
  trucks: BoardTruck[],
  { scope, managerId }: PlannerPick,
  meId: string | undefined,
  team: Pick<Manager, "id">[],
): BoardTruck[] {
  const ids = new Set(scope === "my" ? [meId] : [meId, ...team.map((m) => m.id)]);
  return trucks.filter(
    (x) => (scope === "all" || ids.has(x.manager?.id)) && (!managerId || x.manager?.id === managerId),
  );
}

export interface ManagerGroup {
  /** null = trucks without a manager. */
  id: string | null;
  /** null = me, or no manager: the caller names them. */
  name: string | null;
  trucks: BoardTruck[];
}

/** Trucks by manager: mine first, the others by name, those without one last. */
export function groupByManager(trucks: BoardTruck[], meId: string | undefined): ManagerGroup[] {
  const groups = new Map<string | null, ManagerGroup>();
  for (const x of trucks) {
    const id = x.manager?.id ?? null;
    const group = groups.get(id) ?? { id, name: x.manager && id !== meId ? fullName(x.manager) : null, trucks: [] };
    group.trucks.push(x);
    groups.set(id, group);
  }
  const rank = (g: ManagerGroup) => (g.id === null ? 2 : g.id === meId ? 0 : 1);
  return [...groups.values()].sort((a, b) => rank(a) - rank(b) || (a.name ?? "").localeCompare(b.name ?? ""));
}

/** What needs an eye: trucks without a task (not in repair) and late ones. */
export const truckStats = (trucks: BoardTruck[]) => ({
  total: trucks.length,
  free: trucks.filter((x) => !x.trip && !x.repair).length,
  late: trucks.filter((x) => x.trip?.late).length,
});
