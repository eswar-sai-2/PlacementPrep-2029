import React, { Suspense } from "react";
import { redirect } from "next/navigation";
import { DailyPlannerClient } from "@/components/planner/daily-planner-client";
import { PageHeader } from "@/components/ui/page-header";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  formatSupabaseError,
  isInvalidRefreshTokenError,
} from "@/lib/supabase/errors";
import { getServerUser } from "@/lib/supabase/server";
import { classifyRescheduledTasks } from "@/lib/tasks/reschedule-classification";
import { formatMinutes, getTodayString } from "@/lib/utils/dates";
import { DEFAULT_DAILY_TARGET_MINUTES, DEFAULT_ROADMAP_START_DATE } from "@/lib/constants/defaults";
import type { Subject, Task } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function PlannerPage() {
  const configured = isSupabaseConfigured();
  const todayStr = getTodayString();

  let isAuthenticated = false;
  let userId: string | null = null;
  let tasks: Task[] = [];
  let subjects: Subject[] = [];
  let loadError: string | null = null;
  let preStartRescheduledTaskIds: string[] = [];
  let unclassifiedRescheduleTaskIds: string[] = [];
  let rescheduleHistoryWarning: string | null = null;
  let preparationStartDate = DEFAULT_ROADMAP_START_DATE;
  let dailyStudyTargetMinutes = DEFAULT_DAILY_TARGET_MINUTES;

  if (configured) {
    const { supabase, user, error: userError } = await getServerUser();
    if (supabase) {
      if (userError && isInvalidRefreshTokenError(userError)) {
        redirect("/login?error=session_expired&redirectedFrom=/planner");
      } else if (userError) {
        loadError = `Authentication check failed: ${userError.message}`;
      } else if (user) {
        isAuthenticated = true;
        userId = user.id;

        const [
          { data: tasksData, error: tasksError },
          { data: subjectsData, error: subjectsError },
          { data: settingsData, error: settingsError },
        ] = await Promise.all([
          supabase
            .from("tasks")
            .select("*")
            .eq("user_id", user.id)
            .order("scheduled_date", { ascending: true })
            .order("sort_order", { ascending: true }),
          supabase
            .from("subjects")
            .select("*")
            .eq("user_id", user.id)
            .eq("is_archived", false)
            .order("sort_order", { ascending: true })
            .order("name", { ascending: true }),
          supabase
            .from("user_settings")
            .select("roadmap_start_date,daily_study_target_minutes")
            .eq("user_id", user.id)
            .maybeSingle(),
        ]);
        if (settingsError) loadError = `Could not load preparation settings — ${formatSupabaseError(settingsError)}`;
        if (settingsData?.roadmap_start_date) preparationStartDate = settingsData.roadmap_start_date;
        if (settingsData?.daily_study_target_minutes) dailyStudyTargetMinutes = settingsData.daily_study_target_minutes;

        if (tasksError) {
          loadError = `Could not load tasks — ${formatSupabaseError(tasksError)}`;
        } else {
          tasks = (tasksData ?? []) as Task[];
          const classification = await classifyRescheduledTasks(
            supabase,
            user.id,
            tasks.map(({ id, reschedule_count, scheduled_date, original_scheduled_date }) => ({
              id,
              reschedule_count,
              scheduled_date,
              original_scheduled_date,
            })),
            preparationStartDate
          );
          preStartRescheduledTaskIds = [...classification.preStartTaskIds];
          unclassifiedRescheduleTaskIds = [...classification.unclassifiedTaskIds];
          if (classification.error) {
            rescheduleHistoryWarning = `Some rescheduled tasks could not be classified because their history could not be loaded. They remain preserved and are excluded from official totals. ${formatSupabaseError(classification.error)}`;
          } else if (unclassifiedRescheduleTaskIds.length > 0) {
            rescheduleHistoryWarning = `${unclassifiedRescheduleTaskIds.length} rescheduled task(s) have no matching history row. They remain preserved and are excluded from official totals.`;
          }
        }

        if (subjectsError && !loadError) {
          loadError = `Could not load subjects — ${formatSupabaseError(subjectsError)}`;
        } else {
          subjects = (subjectsData ?? []) as Subject[];
        }
      }
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Daily Planner"
        description={`Plan toward your ${formatMinutes(dailyStudyTargetMinutes)} daily study goal, record actual study time, and reschedule pending tasks while preserving original dates.`}
        badge={configured && isAuthenticated ? "Cloud Synced" : undefined}
      />

      <Suspense
        fallback={
          <div className="rounded-xl border border-[#1c324f] bg-[#0f2036] p-8 text-center text-xs text-[#8ba2be]">
            Loading Daily Planner...
          </div>
        }
      >
        <DailyPlannerClient
          isConfigured={configured}
          isAuthenticated={isAuthenticated}
          initialUserId={userId}
          initialTasks={tasks}
          preparationStartDate={preparationStartDate}
          dailyStudyTargetMinutes={dailyStudyTargetMinutes}
          preStartRescheduledTaskIds={preStartRescheduledTaskIds}
          unclassifiedRescheduleTaskIds={unclassifiedRescheduleTaskIds}
          rescheduleHistoryWarning={rescheduleHistoryWarning}
          initialSubjects={subjects}
          initialError={loadError}
          todayStr={todayStr}
        />
      </Suspense>
    </div>
  );
}
