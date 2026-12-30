import { NextResponse } from "next/server";
import { DEFAULT_SUBJECTS } from "@/lib/constants/defaults";
import { buildInitial12WeekRoadmap } from "@/lib/roadmap/initial-12-week-roadmap";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  formatSupabaseError,
  isInvalidRefreshTokenError,
} from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function POST() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Supabase environment variables are not configured." },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Could not initialize Supabase server client." },
      { status: 500 }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError && isInvalidRefreshTokenError(authError)) {
    return NextResponse.json(
      { error: "Your session expired. Please sign in again.", code: "session_expired" },
      { status: 401 }
    );
  }

  if (authError || !user) {
    return NextResponse.json(
      { error: "You must be signed in to initialize your roadmap." },
      { status: 401 }
    );
  }

  try {
    // 1. Check if the user already has all 12 roadmap weeks initialized
    const { data: existingWeeks, error: existingWeeksError } = await supabase
      .from("roadmap_weeks")
      .select("id, week_number")
      .eq("user_id", user.id);

    if (existingWeeksError) {
      return NextResponse.json(
        { error: formatSupabaseError(existingWeeksError) },
        { status: 500 }
      );
    }

    const existingWeekNumbers = new Set(
      (existingWeeks ?? []).map((w) => w.week_number)
    );
    const allInitialPresent = Array.from({ length: 12 }, (_, i) => i + 1).every(
      (n) => existingWeekNumbers.has(n)
    );

    if (allInitialPresent) {
      const { data: existingTaskWeeks, error: existingTaskWeeksError } = await supabase
        .from("tasks")
        .select("roadmap_week_id")
        .eq("user_id", user.id)
        .not("roadmap_week_id", "is", null);

      if (existingTaskWeeksError) {
        return NextResponse.json(
          { error: formatSupabaseError(existingTaskWeeksError) },
          { status: 500 }
        );
      }

      if ((existingTaskWeeks ?? []).length > 0) {
        return NextResponse.json({
          initialized: false,
          alreadyExists: true,
          message: "Your 12-week roadmap is already initialized.",
        });
      }
    }

    // 2. Ensure default subjects exist in the editable catalog (idempotent via user_id,slug)
    const subjectPayload = DEFAULT_SUBJECTS.map((s, idx) => ({
      user_id: user.id,
      name: s.name,
      slug: s.slug,
      category: s.category,
      color: s.color,
      default_duration_minutes: s.default_duration_minutes,
      sort_order: idx,
    }));

    const { error: subjectsUpsertError } = await supabase
      .from("subjects")
      .upsert(subjectPayload, { onConflict: "user_id,slug", ignoreDuplicates: true });

    if (subjectsUpsertError) {
      return NextResponse.json(
        { error: `Failed to initialize subjects — ${formatSupabaseError(subjectsUpsertError)}` },
        { status: 500 }
      );
    }

    const { data: userSubjects, error: subjectsFetchError } = await supabase
      .from("subjects")
      .select("id, slug")
      .eq("user_id", user.id);

    if (subjectsFetchError) {
      return NextResponse.json(
        { error: formatSupabaseError(subjectsFetchError) },
        { status: 500 }
      );
    }

    const subjectIdBySlug = new Map<string, string>();
    for (const s of userSubjects ?? []) {
      subjectIdBySlug.set(s.slug, s.id);
    }

    // 3. Upsert the 12 roadmap weeks (idempotent via user_id,week_number)
    const seedWeeks = buildInitial12WeekRoadmap();
    const weeksPayload = seedWeeks.map((w) => ({
      user_id: user.id,
      week_number: w.week_number,
      title: w.title,
      focus_summary: w.focus_summary,
      start_date: w.start_date,
      end_date: w.end_date,
      phase: w.phase,
      is_custom: false,
    }));

    const { error: weeksUpsertError } = await supabase
      .from("roadmap_weeks")
      .upsert(weeksPayload, {
        onConflict: "user_id,week_number",
        ignoreDuplicates: true,
      });

    if (weeksUpsertError) {
      return NextResponse.json(
        { error: `Failed to initialize roadmap weeks — ${formatSupabaseError(weeksUpsertError)}` },
        { status: 500 }
      );
    }

    const { data: persistedWeeks, error: weeksFetchError } = await supabase
      .from("roadmap_weeks")
      .select("id, week_number")
      .eq("user_id", user.id)
      .lte("week_number", 12)
      .order("week_number", { ascending: true });

    if (weeksFetchError || !persistedWeeks) {
      return NextResponse.json(
        { error: formatSupabaseError(weeksFetchError) },
        { status: 500 }
      );
    }

    const weekIdByNumber = new Map<number, string>();
    for (const w of persistedWeeks) {
      weekIdByNumber.set(w.week_number, w.id);
    }

    // 4. Upsert all 84 roadmap days (idempotent via user_id,day_date)
    const daysPayload = seedWeeks.flatMap((w) => {
      const weekId = weekIdByNumber.get(w.week_number);
      if (!weekId) return [];
      return w.days.map((d) => ({
        user_id: user.id,
        week_id: weekId,
        day_date: d.day_date,
        day_of_week: d.day_of_week,
        day_name: d.day_name,
        is_revision_day: d.is_revision_day,
        daily_note: d.daily_note,
      }));
    });

    const { error: daysUpsertError } = await supabase
      .from("roadmap_days")
      .upsert(daysPayload, {
        onConflict: "user_id,day_date",
        ignoreDuplicates: true,
      });

    if (daysUpsertError) {
      return NextResponse.json(
        { error: `Failed to initialize roadmap days — ${formatSupabaseError(daysUpsertError)}` },
        { status: 500 }
      );
    }

    const { data: persistedDays, error: daysFetchError } = await supabase
      .from("roadmap_days")
      .select("id, day_date")
      .eq("user_id", user.id)
      .in(
        "week_id",
        persistedWeeks.map((w) => w.id)
      );

    if (daysFetchError) {
      return NextResponse.json(
        { error: formatSupabaseError(daysFetchError) },
        { status: 500 }
      );
    }

    const dayIdByDate = new Map<string, string>();
    for (const d of persistedDays ?? []) {
      dayIdByDate.set(d.day_date, d.id);
    }

    // 5. Check which weeks already have tasks so we never duplicate tasks on retry
    const { data: existingTasks, error: existingTasksError } = await supabase
      .from("tasks")
      .select("roadmap_week_id")
      .eq("user_id", user.id)
      .in(
        "roadmap_week_id",
        persistedWeeks.map((w) => w.id)
      );

    if (existingTasksError) {
      return NextResponse.json(
        { error: formatSupabaseError(existingTasksError) },
        { status: 500 }
      );
    }

    const weeksWithTasks = new Set(
      (existingTasks ?? []).map((t) => t.roadmap_week_id).filter(Boolean)
    );

    const weeksToPopulate = seedWeeks.filter((w) => {
      const weekId = weekIdByNumber.get(w.week_number);
      return weekId && !weeksWithTasks.has(weekId);
    });

    if (weeksToPopulate.length === 0) {
      return NextResponse.json({
        initialized: false,
        alreadyExists: true,
        weeksCount: persistedWeeks.length,
        daysCount: persistedDays?.length ?? 0,
        tasksCreated: 0,
        message: "Your 12-week roadmap is already initialized.",
      });
    }

    // 6. Seed topics only for the active 12-week roadmap (no future AI/ML/OS/CN topics)
    const { data: existingTopics, error: existingTopicsError } = await supabase
      .from("topics")
      .select("id, subject_id, name")
      .eq("user_id", user.id);

    if (existingTopicsError) {
      return NextResponse.json(
        { error: formatSupabaseError(existingTopicsError) },
        { status: 500 }
      );
    }

    const topicIdByKey = new Map<string, string>();
    for (const t of existingTopics ?? []) {
      topicIdByKey.set(`${t.subject_id ?? ""}:${t.name.trim().toLowerCase()}`, t.id);
    }

    const newTopicsPayload: Array<{
      user_id: string;
      subject_id: string | null;
      name: string;
      description: string;
      difficulty: "Beginner" | "Intermediate" | "Advanced";
      status: "Not Started";
      learning_objective: string;
      is_core_foundation: boolean;
    }> = [];
    const queuedTopicKeys = new Set<string>();

    for (const w of weeksToPopulate) {
      for (const d of w.days) {
        for (const task of d.tasks) {
          if (task.is_revision_day_task) continue;
          const subjectId = subjectIdBySlug.get(task.subject_slug) ?? null;
          const key = `${subjectId ?? ""}:${task.title.trim().toLowerCase()}`;
          if (!topicIdByKey.has(key) && !queuedTopicKeys.has(key)) {
            queuedTopicKeys.add(key);
            newTopicsPayload.push({
              user_id: user.id,
              subject_id: subjectId,
              name: task.title.trim(),
              description: task.description,
              difficulty: task.difficulty ?? "Beginner",
              status: "Not Started",
              learning_objective: task.learning_objective,
              is_core_foundation: true,
            });
          }
        }
      }
    }

    if (newTopicsPayload.length > 0) {
      const { data: insertedTopics, error: topicsInsertError } = await supabase
        .from("topics")
        .insert(newTopicsPayload)
        .select("id, subject_id, name");

      if (topicsInsertError) {
        return NextResponse.json(
          { error: `Failed to initialize roadmap topics — ${formatSupabaseError(topicsInsertError)}` },
          { status: 500 }
        );
      }

      for (const t of insertedTopics ?? []) {
        topicIdByKey.set(`${t.subject_id ?? ""}:${t.name.trim().toLowerCase()}`, t.id);
      }
    }

    // 7. Insert all daily tasks for the unpopulated weeks
    const tasksPayload: Array<{
      user_id: string;
      subject_id: string | null;
      topic_id: string | null;
      roadmap_week_id: string;
      roadmap_day_id: string | null;
      activity_slot: string;
      title: string;
      description: string;
      learning_objective: string;
      original_scheduled_date: string;
      scheduled_date: string;
      planned_duration_minutes: number;
      actual_duration_minutes: number;
      status: "Not Started";
      priority: 1 | 2 | 3;
      is_revision_day_task: boolean;
      notes: string;
      sort_order: number;
    }> = [];

    for (const w of weeksToPopulate) {
      const weekId = weekIdByNumber.get(w.week_number);
      if (!weekId) continue;

      for (const d of w.days) {
        const dayId = dayIdByDate.get(d.day_date) ?? null;
        d.tasks.forEach((task, index) => {
          const subjectId = subjectIdBySlug.get(task.subject_slug) ?? null;
          const topicKey = `${subjectId ?? ""}:${task.title.trim().toLowerCase()}`;
          tasksPayload.push({
            user_id: user.id,
            subject_id: subjectId,
            topic_id: task.is_revision_day_task ? null : topicIdByKey.get(topicKey) ?? null,
            roadmap_week_id: weekId,
            roadmap_day_id: dayId,
            activity_slot: task.activity_slot,
            title: task.title,
            description: task.description,
            learning_objective: task.learning_objective,
            original_scheduled_date: d.day_date,
            scheduled_date: d.day_date,
            planned_duration_minutes: task.planned_duration_minutes,
            actual_duration_minutes: 0,
            status: "Not Started",
            priority: task.priority,
            is_revision_day_task: Boolean(task.is_revision_day_task),
            notes: "",
            sort_order: index,
          });
        });
      }
    }

    const BATCH_SIZE = 100;
    let totalInserted = 0;
    for (let i = 0; i < tasksPayload.length; i += BATCH_SIZE) {
      const batch = tasksPayload.slice(i, i + BATCH_SIZE);
      const { error: batchError } = await supabase.from("tasks").insert(batch);
      if (batchError) {
        return NextResponse.json(
          { error: `Failed to insert roadmap tasks — ${formatSupabaseError(batchError)}` },
          { status: 500 }
        );
      }
      totalInserted += batch.length;
    }

    return NextResponse.json({
      initialized: true,
      alreadyExists: false,
      weeksCount: persistedWeeks.length,
      daysCount: persistedDays?.length ?? 0,
      topicsCreated: newTopicsPayload.length,
      tasksCreated: totalInserted,
      message: `Initialized 12 weeks (Dec 28, 2026 – Mar 21, 2027) with ${totalInserted} daily tasks and ${newTopicsPayload.length} learning topics.`,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Unexpected error while initializing roadmap.",
      },
      { status: 500 }
    );
  }
}
