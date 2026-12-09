import { describe, expect, it } from "vitest";
import {
  buildPilotBoard,
  isStaleDeadline,
  pruneObsoleteDependenciesPatch,
  reorderPatches,
  requalifyPatch,
  toggleDonePatch,
} from "./pilotBoard";
import { isBlocked } from "./priority";
import type { StudioItem } from "./types";

const NOW = new Date("2026-12-08T10:00:00");

function item(id: string, overrides: Partial<StudioItem> = {}): StudioItem {
  return {
    id,
    kind: "task",
    title: `Tâche ${id}`,
    description: "",
    status: "backlog",
    order: 0,
    category: "Site web",
    estimateMinutes: 30,
    urgency: 3,
    impact: 3,
    launchCritical: true,
    dependsOn: [],
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("buildPilotBoard — four current priorities", () => {
  const items: StudioItem[] = [
    item("a", { order: 2 }),
    item("b", { order: 1 }),
    item("c", { dependsOn: ["a"], order: 0 }),
    item("d", { status: "done", doneAt: "2026-12-07T09:00:00.000Z" }),
    item("e", { status: "done", doneAt: "2026-12-08T09:00:00.000Z", launchCritical: false }),
    item("f", { launchCritical: false, order: 5 }),
    item("g", { dueDate: "2026-09-01" }),
    item("h", { status: "archived" }),
    item("i", { dependsOn: ["h", "ghost"] }),
    item("j", { launchCritical: false, dependsOn: ["d"] }),
  ];
  const board = buildPilotBoard(items, NOW);

  it("lists open launch work by manual order, splitting ready from waiting", () => {
    expect(board.launch.ready.map((it) => it.id)).toEqual(["i", "b", "a"]);
    expect(board.launch.waiting.map((it) => it.id)).toEqual(["c"]);
    expect(board.counts.launch).toBe(4);
  });

  it("keeps completed work, most recent first", () => {
    expect(board.done.map((it) => it.id)).toEqual(["e", "d"]);
  });

  it("counts only real dependencies (existing, not archived, not done)", () => {
    expect(board.dependencies.map((v) => v.item.id)).toEqual(["c"]);
    expect(board.dependencies[0].waitingOn.map((it) => it.id)).toEqual(["a"]);
    // "i" depends on an archived and a missing item: obsolete, not blocking.
    expect(board.obsoleteLinks.map((v) => v.item.id)).toEqual(["i"]);
    expect(board.obsoleteLinks[0].obsoleteIds).toEqual(["h", "ghost"]);
    // "j" depends on a done item: free to start.
    expect(board.dependencies.some((v) => v.item.id === "j")).toBe(false);
  });

  it("separates post-launch work", () => {
    expect(board.postLaunch.map((it) => it.id)).toEqual(["j", "f"]);
  });

  it("moves deadlines older than 14 days out of the active lanes for requalification", () => {
    expect(board.requalify.map((it) => it.id)).toEqual(["g"]);
    expect(board.launch.ready.some((it) => it.id === "g")).toBe(false);
  });

  it("computes launch progress over non-archived launch-critical items", () => {
    // launch-critical, non archived: a b c d g i → 1 done out of 6
    expect(board.launchProgress).toEqual({ done: 1, total: 6, percent: 17 });
  });
});

describe("isStaleDeadline", () => {
  it("is false without a date, within 14 days, or in the future", () => {
    expect(isStaleDeadline(item("x"), NOW)).toBe(false);
    expect(isStaleDeadline(item("x", { dueDate: "2026-11-30" }), NOW)).toBe(false);
    expect(isStaleDeadline(item("x", { dueDate: "2027-01-10" }), NOW)).toBe(false);
  });
  it("is true beyond 14 days in the past", () => {
    expect(isStaleDeadline(item("x", { dueDate: "2026-11-20" }), NOW)).toBe(true);
  });
});

describe("isBlocked — real dependencies only", () => {
  it("ignores archived and missing dependencies", () => {
    const all = [item("dep", { status: "archived" }), item("x", { dependsOn: ["dep", "missing"] })];
    expect(isBlocked(all[1], all)).toBe(false);
  });
  it("still blocks on an open dependency", () => {
    const all = [item("dep"), item("x", { dependsOn: ["dep"] })];
    expect(isBlocked(all[1], all)).toBe(true);
  });
});

describe("actions", () => {
  it("toggles done ⇄ à faire (reversible checkbox)", () => {
    expect(toggleDonePatch(item("x"))).toEqual({ status: "done" });
    expect(toggleDonePatch(item("x", { status: "in_progress" }))).toEqual({ status: "done" });
    expect(toggleDonePatch(item("x", { status: "done" }))).toEqual({ status: "backlog" });
  });

  it("reorders by swapping order slots and only patches what changed", () => {
    const list = [item("a", { order: 10 }), item("b", { order: 20 }), item("c", { order: 30 })];
    expect(reorderPatches(list, "c", -1)).toEqual([
      { id: "c", order: 20 },
      { id: "b", order: 30 },
    ]);
    expect(reorderPatches(list, "a", -1)).toEqual([]);
    expect(reorderPatches(list, "c", 1)).toEqual([]);
  });

  it("renumbers densely when legacy items share the same order", () => {
    const list = [item("a", { order: 4 }), item("b", { order: 4 }), item("c", { order: 4 })];
    const patches = reorderPatches(list, "b", 1);
    const result = new Map(list.map((it) => [it.id, it.order]));
    patches.forEach((p) => result.set(p.id, p.order));
    const sorted = [...result.entries()].sort((x, y) => x[1] - y[1]).map(([id]) => id);
    expect(sorted).toEqual(["a", "c", "b"]);
    expect(new Set(result.values()).size).toBe(3);
  });

  it("builds requalification patches", () => {
    expect(requalifyPatch({ type: "reschedule", dueDate: "2027-01-15" })).toEqual({ dueDate: "2027-01-15" });
    expect(requalifyPatch({ type: "clear-date" })).toEqual({ dueDate: "" });
    expect(requalifyPatch({ type: "post-launch" })).toEqual({ launchCritical: false, dueDate: "" });
    expect(requalifyPatch({ type: "launch" })).toEqual({ launchCritical: true });
    expect(() => requalifyPatch({ type: "reschedule", dueDate: "15/01/2027" })).toThrow();
  });

  it("prunes only obsolete dependency links", () => {
    const view = { item: item("x", { dependsOn: ["live", "old"] }), waitingOn: [], obsoleteIds: ["old"] };
    expect(pruneObsoleteDependenciesPatch(view)).toEqual({ dependsOn: ["live"] });
  });
});
