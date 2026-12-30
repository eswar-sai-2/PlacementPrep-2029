import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  classifyRescheduledTasks,
  type RescheduleCandidate,
} from "./reschedule-classification";

interface HistoryRow {
  task_id: string;
  user_id?: string;
  created_at: string;
}

function createMockSupabase(
  historyRows: HistoryRow[],
  options?: { error?: { message: string } | null }
): { client: SupabaseClient; queriedTaskIds: string[] } {
  const queriedTaskIds: string[] = [];

  const client = {
    from(table: string) {
      assert.equal(table, "task_reschedule_history");
      let userIdFilter: string | null = null;
      let taskIdsFilter: string[] = [];

      const builder = {
        select() {
          return builder;
        },
        eq(column: string, value: string) {
          if (column === "user_id") userIdFilter = value;
          return builder;
        },
        in(column: string, values: string[]) {
          if (column === "task_id") {
            taskIdsFilter = values;
            queriedTaskIds.push(...values);
          }
          return builder;
        },
        order() {
          return builder;
        },
        async range(from: number, to: number) {
          if (options?.error) {
            return { data: null, error: options.error };
          }
          const filtered = historyRows
            .filter(
              (row) =>
                (row.user_id === undefined || row.user_id === userIdFilter) &&
                taskIdsFilter.includes(row.task_id)
            )
            .slice(from, to + 1)
            .map(({ task_id, created_at }) => ({ task_id, created_at }));
          return { data: filtered, error: null };
        },
      };

      return builder;
    },
  } as unknown as SupabaseClient;

  return { client, queriedTaskIds };
}

describe("classifyRescheduledTasks", () => {
  const userId = "user-1";
  const startDate = "2027-01-04";

  it("includes alignment-affected tasks (date diff, reschedule_count = 0, no history) without warning", async () => {
    const tasks: RescheduleCandidate[] = [
      {
        id: "aligned-1",
        reschedule_count: 0,
        scheduled_date: "2027-01-04",
        original_scheduled_date: "2027-01-01",
      },
      {
        id: "aligned-2",
        reschedule_count: 0,
        scheduled_date: "2027-01-11",
        original_scheduled_date: "2027-01-08",
      },
    ];
    const { client } = createMockSupabase([]);

    const result = await classifyRescheduledTasks(client, userId, tasks, startDate);

    assert.equal(result.error, null);
    assert.equal(result.preStartTaskIds.size, 0);
    assert.equal(result.unclassifiedTaskIds.size, 0);
  });

  it("does not query history for untouched tasks with matching dates and reschedule_count = 0", async () => {
    const tasks: RescheduleCandidate[] = [
      {
        id: "untouched-1",
        reschedule_count: 0,
        scheduled_date: "2027-01-04",
        original_scheduled_date: "2027-01-04",
      },
    ];
    const { client, queriedTaskIds } = createMockSupabase([]);

    const result = await classifyRescheduledTasks(client, userId, tasks, startDate);

    assert.equal(result.error, null);
    assert.equal(result.preStartTaskIds.size, 0);
    assert.equal(result.unclassifiedTaskIds.size, 0);
    assert.deepEqual(queriedTaskIds, []);
  });

  it("keeps tasks scheduled on or after January 4 even if rescheduled before start date", async () => {
    const tasks: RescheduleCandidate[] = [
      {
        id: "jan4-1",
        reschedule_count: 1,
        scheduled_date: "2027-01-04",
        original_scheduled_date: "2027-01-01",
      },
    ];
    const { client } = createMockSupabase([
      { task_id: "jan4-1", created_at: "2026-12-30T10:00:00+05:30" },
    ]);

    const result = await classifyRescheduledTasks(client, userId, tasks, startDate);

    assert.equal(result.error, null);
    assert.equal(result.preStartTaskIds.size, 0);
    assert.equal(result.unclassifiedTaskIds.size, 0);
  });

  it("classifies genuine pre-start manual reschedules still scheduled before start date as preStartTaskIds", async () => {
    const tasks: RescheduleCandidate[] = [
      {
        id: "prestart-manual",
        reschedule_count: 1,
        scheduled_date: "2026-12-30",
        original_scheduled_date: "2026-12-29",
      },
    ];
    const { client } = createMockSupabase([
      { task_id: "prestart-manual", created_at: "2026-12-30T10:00:00+05:30" },
    ]);

    const result = await classifyRescheduledTasks(client, userId, tasks, startDate);

    assert.equal(result.error, null);
    assert.deepEqual([...result.preStartTaskIds], ["prestart-manual"]);
    assert.equal(result.unclassifiedTaskIds.size, 0);
  });

  it("still classifies a date-diff task with reschedule_count = 0 as pre-start when scheduled before start date and history exists before start date", async () => {
    const tasks: RescheduleCandidate[] = [
      {
        id: "prestart-stale-count",
        reschedule_count: 0,
        scheduled_date: "2027-01-02",
        original_scheduled_date: "2027-01-01",
      },
    ];
    const { client } = createMockSupabase([
      { task_id: "prestart-stale-count", created_at: "2026-12-29T18:30:00+05:30" },
    ]);

    const result = await classifyRescheduledTasks(client, userId, tasks, startDate);

    assert.equal(result.error, null);
    assert.deepEqual([...result.preStartTaskIds], ["prestart-stale-count"]);
    assert.equal(result.unclassifiedTaskIds.size, 0);
  });

  it("keeps post-start manually rescheduled tasks in official totals", async () => {
    const tasks: RescheduleCandidate[] = [
      {
        id: "poststart-manual",
        reschedule_count: 1,
        scheduled_date: "2027-01-09",
        original_scheduled_date: "2027-01-05",
      },
    ];
    const { client } = createMockSupabase([
      { task_id: "poststart-manual", created_at: "2027-01-04T00:00:00+05:30" },
    ]);

    const result = await classifyRescheduledTasks(client, userId, tasks, startDate);

    assert.equal(result.error, null);
    assert.equal(result.preStartTaskIds.size, 0);
    assert.equal(result.unclassifiedTaskIds.size, 0);
  });

  it("uses the latest history timestamp when a task has multiple reschedule records", async () => {
    const tasks: RescheduleCandidate[] = [
      {
        id: "rescheduled-twice",
        reschedule_count: 2,
        scheduled_date: "2027-01-10",
        original_scheduled_date: "2027-01-04",
      },
    ];
    const { client } = createMockSupabase([
      { task_id: "rescheduled-twice", created_at: "2026-12-30T10:00:00+05:30" },
      { task_id: "rescheduled-twice", created_at: "2027-01-05T09:00:00+05:30" },
    ]);

    const result = await classifyRescheduledTasks(client, userId, tasks, startDate);

    assert.equal(result.error, null);
    assert.equal(result.preStartTaskIds.size, 0);
    assert.equal(result.unclassifiedTaskIds.size, 0);
  });

  it("flags manual reschedules (reschedule_count > 0) with missing history as unclassified", async () => {
    const tasks: RescheduleCandidate[] = [
      {
        id: "missing-history",
        reschedule_count: 1,
        scheduled_date: "2027-01-08",
        original_scheduled_date: "2027-01-04",
      },
    ];
    const { client } = createMockSupabase([]);

    const result = await classifyRescheduledTasks(client, userId, tasks, startDate);

    assert.equal(result.error, null);
    assert.equal(result.preStartTaskIds.size, 0);
    assert.deepEqual([...result.unclassifiedTaskIds], ["missing-history"]);
  });

  it("handles the 324-task roadmap dataset: 188 untouched, 132 aligned, 4 rescheduled before start onto January 4", async () => {
    const untouched: RescheduleCandidate[] = Array.from({ length: 188 }, (_, i) => ({
      id: `untouched-${i}`,
      reschedule_count: 0,
      scheduled_date: "2027-01-10",
      original_scheduled_date: "2027-01-10",
    }));
    const aligned: RescheduleCandidate[] = Array.from({ length: 132 }, (_, i) => ({
      id: `aligned-${i}`,
      reschedule_count: 0,
      scheduled_date: "2027-01-11",
      original_scheduled_date: "2027-01-08",
    }));
    const jan4Rescheduled: RescheduleCandidate[] = Array.from({ length: 4 }, (_, i) => ({
      id: `jan4-${i}`,
      reschedule_count: 1,
      scheduled_date: "2027-01-04",
      original_scheduled_date: "2027-01-01",
    }));
    const allTasks = [...untouched, ...aligned, ...jan4Rescheduled];
    const historyRows: HistoryRow[] = jan4Rescheduled.map((task) => ({
      task_id: task.id,
      created_at: "2026-12-30T12:00:00+05:30",
    }));
    const { client } = createMockSupabase(historyRows);

    const result = await classifyRescheduledTasks(client, userId, allTasks, startDate);

    assert.equal(result.error, null);
    assert.equal(result.unclassifiedTaskIds.size, 0);
    assert.equal(result.preStartTaskIds.size, 0);
    const excluded = new Set([...result.preStartTaskIds, ...result.unclassifiedTaskIds]);
    const officialPlanned = allTasks.filter((task) => !excluded.has(task.id));
    assert.equal(officialPlanned.length, 324);
  });

  it("marks affected candidates unclassified when history query returns an error", async () => {
    const tasks: RescheduleCandidate[] = [
      {
        id: "aligned-on-error",
        reschedule_count: 0,
        scheduled_date: "2027-01-11",
        original_scheduled_date: "2027-01-08",
      },
      {
        id: "manual-on-error",
        reschedule_count: 1,
        scheduled_date: "2027-01-12",
        original_scheduled_date: "2027-01-04",
      },
    ];
    const { client } = createMockSupabase([], { error: { message: "db unavailable" } });

    const result = await classifyRescheduledTasks(client, userId, tasks, startDate);

    assert.deepEqual(result.error, { message: "db unavailable" });
    assert.equal(result.preStartTaskIds.size, 0);
    assert.deepEqual(
      [...result.unclassifiedTaskIds].sort(),
      ["aligned-on-error", "manual-on-error"]
    );
  });
});
