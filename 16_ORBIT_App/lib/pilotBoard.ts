import { daysUntil } from "./priority";
import type { ItemStatus, StudioItem, UpdateItemPatch } from "./types";

/**
 * Tableau de pilotage Orbit — pure view-model over the existing Studio Brain.
 *
 * No second task store: every section below is derived from the same
 * StudioItem list that Redis already persists, and every action returns an
 * UpdateItemPatch for the existing PATCH /api/studio/items/[id] route.
 *
 * Four current priorities, plus one maintenance lane:
 *  1. launch        open launch-critical work with a current (or no) deadline
 *  2. done          completed work, reversible (can be unchecked)
 *  3. dependencies  open work waiting on a *real* dependency (existing,
 *                   non-archived, not yet done)
 *  4. postLaunch    open work that is not launch-critical
 *  +  requalify     open work whose deadline passed more than 14 days ago:
 *                   kept out of the active lanes until the user decides
 */

/** Deadlines older than this are historical, not "today's priorities". */
export const STALE_DEADLINE_DAYS = 14;

export function isOpen(item: StudioItem): boolean {
  return item.status !== "done" && item.status !== "archived";
}

export function isStaleDeadline(item: StudioItem, now: Date = new Date()): boolean {
  const remaining = daysUntil(item.dueDate, now);
  return remaining !== null && remaining < -STALE_DEADLINE_DAYS;
}

export interface DependencyView {
  item: StudioItem;
  /** Existing, non-archived dependencies that are not done yet. */
  waitingOn: StudioItem[];
  /** Dependency ids pointing to archived or missing items — not real blockers. */
  obsoleteIds: string[];
}

export function describeDependencies(item: StudioItem, byId: Map<string, StudioItem>): DependencyView {
  const waitingOn: StudioItem[] = [];
  const obsoleteIds: string[] = [];
  for (const depId of item.dependsOn) {
    const dep = byId.get(depId);
    if (!dep || dep.status === "archived") obsoleteIds.push(depId);
    else if (dep.status !== "done") waitingOn.push(dep);
  }
  return { item, waitingOn, obsoleteIds };
}

export interface PilotBoard {
  launch: { ready: StudioItem[]; waiting: StudioItem[] };
  done: StudioItem[];
  dependencies: DependencyView[];
  /** Open items whose dependsOn still lists archived/missing items. */
  obsoleteLinks: DependencyView[];
  postLaunch: StudioItem[];
  requalify: StudioItem[];
  counts: { launch: number; done: number; dependencies: number; postLaunch: number; requalify: number };
  launchProgress: { done: number; total: number; percent: number };
}

const byOrder = (a: StudioItem, b: StudioItem) => a.order - b.order || a.createdAt.localeCompare(b.createdAt);
const byDoneDesc = (a: StudioItem, b: StudioItem) =>
  (b.doneAt ?? b.updatedAt).localeCompare(a.doneAt ?? a.updatedAt);

export function buildPilotBoard(items: StudioItem[], now: Date = new Date()): PilotBoard {
  const byId = new Map(items.map((it) => [it.id, it]));
  const open = items.filter(isOpen);
  const current = open.filter((it) => !isStaleDeadline(it, now));

  const launchOpen = current.filter((it) => it.launchCritical).sort(byOrder);
  const isWaiting = (it: StudioItem) => describeDependencies(it, byId).waitingOn.length > 0;
  const ready = launchOpen.filter((it) => !isWaiting(it));
  const waiting = launchOpen.filter(isWaiting);

  const postLaunch = current.filter((it) => !it.launchCritical).sort(byOrder);
  const requalify = open.filter((it) => isStaleDeadline(it, now)).sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""));
  const done = items.filter((it) => it.status === "done").sort(byDoneDesc);

  const views = open.map((it) => describeDependencies(it, byId));
  const dependencies = views
    .filter((v) => v.waitingOn.length > 0)
    .sort((a, b) => Number(b.item.launchCritical) - Number(a.item.launchCritical) || byOrder(a.item, b.item));
  const obsoleteLinks = views.filter((v) => v.obsoleteIds.length > 0);

  const launchScope = items.filter((it) => it.launchCritical && it.status !== "archived");
  const launchDone = launchScope.filter((it) => it.status === "done").length;

  return {
    launch: { ready, waiting },
    done,
    dependencies,
    obsoleteLinks,
    postLaunch,
    requalify,
    counts: {
      launch: launchOpen.length,
      done: done.length,
      dependencies: dependencies.length,
      postLaunch: postLaunch.length,
      requalify: requalify.length,
    },
    launchProgress: {
      done: launchDone,
      total: launchScope.length,
      percent: launchScope.length ? Math.round((launchDone / launchScope.length) * 100) : 0,
    },
  };
}

/* ------------------------------------------------------------------------ *
 * Actions → patches for the existing Studio Brain PATCH route.
 * ------------------------------------------------------------------------ */

/** Reversible checkbox: done ⇄ à faire. Blocking is re-derived server-side. */
export function toggleDonePatch(item: StudioItem): UpdateItemPatch {
  const next: ItemStatus = item.status === "done" ? "backlog" : "done";
  return { status: next };
}

/**
 * Moves `id` one step up/down within `list` (already displayed in order) and
 * returns the minimal set of `order` patches. Re-uses the list's own order
 * slots so items outside the list keep their relative position; falls back
 * to a dense sequence when slots collide (legacy items sharing an order).
 */
export function reorderPatches(list: StudioItem[], id: string, direction: -1 | 1): Array<{ id: string; order: number }> {
  const index = list.findIndex((it) => it.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= list.length) return [];

  const moved = [...list];
  [moved[index], moved[target]] = [moved[target], moved[index]];

  let slots = list.map((it) => it.order).sort((a, b) => a - b);
  if (new Set(slots).size !== slots.length) {
    const base = Math.max(0, slots[0] ?? 0);
    slots = list.map((_, i) => base + i);
  }

  return moved
    .map((it, i) => ({ id: it.id, order: slots[i] }))
    .filter((patch) => byIdOrder(list, patch.id) !== patch.order);
}

function byIdOrder(list: StudioItem[], id: string): number | undefined {
  return list.find((it) => it.id === id)?.order;
}

export type RequalifyAction =
  | { type: "reschedule"; dueDate: string }
  | { type: "clear-date" }
  | { type: "post-launch" }
  | { type: "launch" };

export function requalifyPatch(action: RequalifyAction): UpdateItemPatch {
  switch (action.type) {
    case "reschedule":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(action.dueDate)) throw new Error("La date doit être au format AAAA-MM-JJ.");
      return { dueDate: action.dueDate };
    case "clear-date":
      return { dueDate: "" };
    case "post-launch":
      return { launchCritical: false, dueDate: "" };
    case "launch":
      return { launchCritical: true };
  }
}

/** Keeps only dependency ids that still point to a live (non-archived) item. */
export function pruneObsoleteDependenciesPatch(view: DependencyView): UpdateItemPatch {
  return { dependsOn: view.item.dependsOn.filter((id) => !view.obsoleteIds.includes(id)) };
}
