import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Reversible checkboxes, persisted through the existing Studio Brain
 * (Redis-backed updateItem — no parallel store). Uses the same in-memory
 * Upstash mock as studioBrain.unblock.test.ts.
 */
vi.mock("@upstash/redis", () => {
  function getStore(): Map<string, unknown> {
    const g = globalThis as unknown as { __mockRedisStore?: Map<string, unknown> };
    if (!g.__mockRedisStore) g.__mockRedisStore = new Map();
    return g.__mockRedisStore;
  }
  class MockRedis {
    static fromEnv() {
      return new MockRedis();
    }
    async get<T>(key: string): Promise<T | null> {
      const store = getStore();
      if (!store.has(key)) return null;
      return JSON.parse(JSON.stringify(store.get(key))) as T;
    }
    async set(key: string, value: unknown): Promise<"OK"> {
      getStore().set(key, JSON.parse(JSON.stringify(value)));
      return "OK";
    }
  }
  return { Redis: MockRedis };
});

beforeEach(() => {
  (globalThis as unknown as { __mockRedisStore?: Map<string, unknown> }).__mockRedisStore = new Map();
  process.env.UPSTASH_REDIS_REST_URL = "https://mock.upstash.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token";
  vi.resetModules();
});

const base = {
  kind: "task" as const,
  description: "",
  category: "Site web",
  estimateMinutes: 30,
  urgency: 4,
  impact: 4,
  launchCritical: true,
};

describe("reversible completion", () => {
  it("checks, unchecks and re-checks a task, persisting each state", async () => {
    const { createItem, updateItem, getItem, listActivity } = await import("./studioBrain");
    const task = await createItem({ ...base, title: "Vérifier le parcours", dependsOn: [] });

    const checked = await updateItem(task.id, { status: "done" });
    expect(checked.status).toBe("done");
    expect(checked.doneAt).toBeTruthy();
    expect((await getItem(task.id))?.status).toBe("done");

    const unchecked = await updateItem(task.id, { status: "backlog" });
    expect(unchecked.status).toBe("backlog");
    expect(unchecked.doneAt).toBeUndefined();
    const reread = await getItem(task.id);
    expect(reread?.status).toBe("backlog");
    expect(reread?.doneAt).toBeUndefined();

    const activity = await listActivity(5);
    expect(activity.some((entry) => entry.message.includes("décoché"))).toBe(true);

    const rechecked = await updateItem(task.id, { status: "done" });
    expect(rechecked.status).toBe("done");
    expect(rechecked.doneAt).toBeTruthy();
  });

  it("re-blocks dependents when a prerequisite is unchecked", async () => {
    const { createItem, updateItem, getItem } = await import("./studioBrain");
    const upstream = await createItem({ ...base, title: "Prérequis", dependsOn: [] });
    const downstream = await createItem({ ...base, title: "Suite", dependsOn: [upstream.id] });

    await updateItem(upstream.id, { status: "done" });
    expect((await getItem(downstream.id))?.status).not.toBe("blocked");

    await updateItem(upstream.id, { status: "backlog" });
    expect((await getItem(downstream.id))?.status).toBe("blocked");
  });

  it("does not block on an archived dependency", async () => {
    const { createItem, archiveItem, getItem } = await import("./studioBrain");
    const old = await createItem({ ...base, title: "Ancienne homepage", dependsOn: [] });
    const task = await createItem({ ...base, title: "Validation visuelle", dependsOn: [old.id] });
    expect((await getItem(task.id))?.status).toBe("blocked");

    await archiveItem(old.id);
    expect((await getItem(task.id))?.status).toBe("backlog");
  });

  it("clears an old due date and moves work to post-launch (requalification)", async () => {
    const { createItem, updateItem, getItem } = await import("./studioBrain");
    const task = await createItem({ ...base, title: "Ancien sprint", dueDate: "2026-09-01", dependsOn: [] });
    await updateItem(task.id, { launchCritical: false, dueDate: undefined });
    const reread = await getItem(task.id);
    expect(reread?.dueDate).toBeUndefined();
    expect(reread?.launchCritical).toBe(false);
  });
});
