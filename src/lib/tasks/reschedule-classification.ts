import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_ROADMAP_START_DATE } from "@/lib/constants/defaults";
import { readAllPages } from "@/lib/supabase/read-all-pages";

export interface RescheduleCandidate {
  id: string;
  reschedule_count: number;
  scheduled_date?: string;
  original_scheduled_date?: string | null;
}

export interface RescheduleClassification {
  preStartTaskIds: Set<string>;
  unclassifiedTaskIds: Set<string>;
  error: { message: string } | null;
}

export async function classifyRescheduledTasks(
  supabase: SupabaseClient,
  userId: string,
  tasks: RescheduleCandidate[],
  preparationStartDate = DEFAULT_ROADMAP_START_DATE
): Promise<RescheduleClassification> {
  const rescheduledTasks = tasks.filter((task) =>
    task.reschedule_count > 0 ||
    (task.scheduled_date !== undefined &&
      task.original_scheduled_date !== undefined &&
      task.original_scheduled_date !== null &&
      task.original_scheduled_date !== task.scheduled_date)
  );
  const preStartTaskIds = new Set<string>();
  const unclassifiedTaskIds = new Set<string>();
  if (rescheduledTasks.length === 0) {
    return { preStartTaskIds, unclassifiedTaskIds, error: null };
  }

  const taskIds = rescheduledTasks.map((task) => task.id);
  const historyResult = await readAllPages<{ task_id: string; created_at: string }>(async (from, to) => {
    const { data, error } = await supabase
      .from("task_reschedule_history")
      .select("task_id,created_at")
      .eq("user_id", userId)
      .in("task_id", taskIds)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to);
    return { data, error };
  });

  if (historyResult.error) {
    for (const task of rescheduledTasks) unclassifiedTaskIds.add(task.id);
    return { preStartTaskIds, unclassifiedTaskIds, error: historyResult.error };
  }

  const latestHistoryAt = new Map<string, number>();
  for (const row of historyResult.data) {
    const timestamp = Date.parse(row.created_at);
    if (!Number.isFinite(timestamp)) continue;
    const previous = latestHistoryAt.get(row.task_id);
    if (previous === undefined || timestamp > previous) latestHistoryAt.set(row.task_id, timestamp);
  }

  const preparationStartMs = Date.parse(`${preparationStartDate}T00:00:00+05:30`);
  for (const task of rescheduledTasks) {
    const latest = latestHistoryAt.get(task.id);
    if (latest === undefined) {
      // A date difference alone with reschedule_count === 0 and no history row
      // can result from roadmap alignment rather than manual rescheduling.
      if (task.reschedule_count > 0) {
        unclassifiedTaskIds.add(task.id);
      }
    } else if (
      latest < preparationStartMs &&
      (task.scheduled_date === undefined || task.scheduled_date < preparationStartDate)
    ) {
      preStartTaskIds.add(task.id);
    }
  }

  return { preStartTaskIds, unclassifiedTaskIds, error: null };
}
