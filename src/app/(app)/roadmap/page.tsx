import { redirect } from "next/navigation";
import { RoadmapClient } from "@/components/roadmap/roadmap-client";
import { PageHeader } from "@/components/ui/page-header";
import { formatSupabaseError, isInvalidRefreshTokenError } from "@/lib/supabase/errors";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getServerUser } from "@/lib/supabase/server";
import { DEFAULT_ROADMAP_START_DATE } from "@/lib/constants/defaults";
import { addDays, formatDisplayDate } from "@/lib/utils/dates";
import type { RoadmapDay, RoadmapWeek, Subject, Task, Topic, UserSettings } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function RoadmapPage() {
  const configured = isSupabaseConfigured();
  let userId: string | null = null;
  let weeks: RoadmapWeek[] = [];
  let days: RoadmapDay[] = [];
  let topics: Topic[] = [];
  let tasks: Task[] = [];
  let subjects: Subject[] = [];
  let settings: UserSettings | null = null;
  let loadError: string | null = null;

  if (configured) {
    const { supabase, user, error: userError } = await getServerUser();
    if (supabase) {
      if (userError && isInvalidRefreshTokenError(userError)) {
        redirect("/login?error=session_expired&redirectedFrom=/roadmap");
      }
      if (userError) {
        loadError = `Could not verify your session: ${userError.message}`;
      } else if (user) {
        userId = user.id;
        const [
          { data: weekData, error: weekError },
          { data: dayData, error: dayError },
          { data: taskData, error: taskError },
          { data: subjectData, error: subjectError },
          { data: settingsData, error: settingsError },
        ] = await Promise.all([
          supabase
            .from("roadmap_weeks")
            .select("id,user_id,week_number,title,focus_summary,start_date,end_date,phase,is_custom,created_at,updated_at")
            .eq("user_id", user.id)
            .order("week_number"),
          supabase
            .from("roadmap_days")
            .select("id,user_id,week_id,day_date,day_of_week,day_name,is_revision_day,daily_note,created_at,updated_at")
            .eq("user_id", user.id)
            .order("day_date"),
          supabase
            .from("tasks")
            .select("id,user_id,subject_id,topic_id,roadmap_week_id,roadmap_day_id,activity_slot,title,description,learning_objective,original_scheduled_date,scheduled_date,planned_duration_minutes,actual_duration_minutes,status,priority,is_revision_day_task,completed_at,reschedule_count,sort_order")
            .eq("user_id", user.id)
            .not("roadmap_week_id", "is", null),
          supabase
            .from("subjects")
            .select("id,user_id,name,slug,category,color,default_duration_minutes,description,is_archived,sort_order,created_at,updated_at")
            .eq("user_id", user.id)
            .eq("is_archived", false)
            .order("sort_order"),
          supabase
            .from("user_settings")
            .select("*")
            .eq("user_id", user.id)
            .maybeSingle(),
        ]);

        const topicIds = [...new Set((taskData ?? [])
          .map((task) => task.topic_id)
          .filter((topicId): topicId is string => typeof topicId === "string"))];
        const { data: topicData, error: topicError } = topicIds.length
          ? await supabase
            .from("topics")
            .select("id,user_id,subject_id,name,description,difficulty,status,learning_objective,date_started,date_completed,total_time_minutes,understanding_rating,is_core_foundation,created_at,updated_at")
            .eq("user_id", user.id)
            .in("id", topicIds)
          : { data: [], error: null };

        const firstError = weekError || dayError || topicError || taskError || subjectError || settingsError;
        if (firstError) {
          loadError = `Could not load roadmap data — ${formatSupabaseError(firstError)}`;
        } else {
          weeks = (weekData ?? []) as RoadmapWeek[];
          days = (dayData ?? []) as RoadmapDay[];
          topics = (topicData ?? []) as Topic[];
          tasks = (taskData ?? []) as Task[];
          subjects = (subjectData ?? []) as Subject[];
          settings = settingsData as UserSettings | null;
        }
      }
    }
  }

  const startDate = settings?.roadmap_start_date ?? DEFAULT_ROADMAP_START_DATE;
  const endDate = addDays(startDate, 83);
  return (
    <div className="space-y-6">
      <PageHeader
        title="12-Week Roadmap"
        description={`Follow the existing placement preparation plan from ${formatDisplayDate(startDate, { month: "long", day: "numeric" })} to ${formatDisplayDate(endDate, { month: "long", day: "numeric", year: "numeric" })}, then add your own future weeks.`}
        badge={configured && userId ? "Stage 3 · Cloud Synced" : "Stage 3"}
      />
      <RoadmapClient
        isConfigured={configured}
        userId={userId}
        initialWeeks={weeks}
        initialDays={days}
        initialTopics={topics}
        initialTasks={tasks}
        initialSubjects={subjects}
        initialSettings={settings}
        initialError={loadError}
      />
    </div>
  );
}
