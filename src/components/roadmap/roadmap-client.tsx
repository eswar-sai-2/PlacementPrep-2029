"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Loader2,
  Map as MapIcon,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  DEFAULT_DAILY_TARGET_MINUTES,
  DEFAULT_ROADMAP_START_DATE,
  DEFAULT_SUBJECTS,
} from "@/lib/constants/defaults";
import { buildInitial12WeekRoadmap } from "@/lib/roadmap/initial-12-week-roadmap";
import { createClient } from "@/lib/supabase/client";
import { formatSupabaseError } from "@/lib/supabase/errors";
import { addDays, diffDays, formatDisplayDate, getTodayString } from "@/lib/utils/dates";
import type {
  RoadmapDay,
  RoadmapWeek,
  Subject,
  Task,
  Topic,
  UserSettings,
} from "@/types/database";

interface RoadmapClientProps {
  isConfigured: boolean;
  userId: string | null;
  initialWeeks: RoadmapWeek[];
  initialDays: RoadmapDay[];
  initialTopics: Topic[];
  initialTasks: Task[];
  initialSubjects: Subject[];
  initialSettings: UserSettings | null;
  initialError: string | null;
}

interface TopicForm {
  dayId: string;
  subjectId: string;
  name: string;
  description: string;
  learningObjective: string;
  difficulty: Topic["difficulty"];
  activitySlot: string;
  plannedMinutes: number;
}

interface WeekForm {
  title: string;
  focusSummary: string;
  startDate: string;
}

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const LEGACY_ROADMAP_START_DATE = "2026-12-28";
const ACTIVITY_SLOTS = [
  "DSA with Python",
  "Python / SQL / DBMS",
  "Project Development",
  "Aptitude / English",
  "Revision & Testing",
];

function blankTopicForm(dayId = ""): TopicForm {
  return {
    dayId,
    subjectId: "",
    name: "",
    description: "",
    learningObjective: "",
    difficulty: "Beginner",
    activitySlot: ACTIVITY_SLOTS[0],
    plannedMinutes: 30,
  };
}

function isOfficialCompletion(
  task: Pick<Task, "status" | "completed_at">,
  preparationStartDate: string
) {
  return task.status === "Completed" &&
    task.completed_at !== null &&
    new Date(task.completed_at).getTime() >= Date.parse(`${preparationStartDate}T00:00:00+05:30`);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

export function RoadmapClient({
  isConfigured,
  userId,
  initialWeeks,
  initialDays,
  initialTopics,
  initialTasks,
  initialSubjects,
  initialSettings,
  initialError,
}: RoadmapClientProps) {
  const router = useRouter();
  const [weeks, setWeeks] = useState(initialWeeks);
  const [days, setDays] = useState(initialDays);
  const [topics, setTopics] = useState(initialTopics);
  const [tasks, setTasks] = useState(initialTasks);
  const [subjects, setSubjects] = useState(initialSubjects);
  const [error, setError] = useState(initialError);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [topicEditor, setTopicEditor] = useState<{
    topic: Topic | null;
    task: Task | null;
    form: TopicForm;
  } | null>(null);
  const [deletingTopic, setDeletingTopic] = useState<Topic | null>(null);
  const [deletingWeek, setDeletingWeek] = useState<RoadmapWeek | null>(null);
  const [deleteWeekError, setDeleteWeekError] = useState<string | null>(null);
  const [weekEditor, setWeekEditor] = useState<WeekForm | null>(null);
  const [preparationStartDate, setPreparationStartDate] = useState(
    initialSettings?.roadmap_start_date ?? DEFAULT_ROADMAP_START_DATE
  );
  const [dailyStudyGoal, setDailyStudyGoal] = useState(
    String(initialSettings?.daily_study_target_minutes ?? DEFAULT_DAILY_TARGET_MINUTES)
  );
  const [preferredRevisionDay, setPreferredRevisionDay] = useState(
    String(initialSettings?.weekly_revision_day ?? 7)
  );

  useEffect(() => {
    setWeeks(initialWeeks);
    setDays(initialDays);
    setTopics(initialTopics);
    setTasks(initialTasks);
    setSubjects(initialSubjects);
    setError(initialError);
    if (initialSettings) {
      setPreparationStartDate(initialSettings.roadmap_start_date);
      setDailyStudyGoal(String(initialSettings.daily_study_target_minutes));
      setPreferredRevisionDay(String(initialSettings.weekly_revision_day));
    }
  }, [initialWeeks, initialDays, initialTopics, initialTasks, initialSubjects, initialSettings, initialError]);

  const subjectsById = useMemo(
    () => new Map(subjects.map((subject) => [subject.id, subject])),
    [subjects]
  );
  const daysById = useMemo(
    () => new Map(days.map((day) => [day.id, day])),
    [days]
  );
  const topicsById = useMemo(
    () => new Map(topics.map((topic) => [topic.id, topic])),
    [topics]
  );
  const daysByWeekId = useMemo(() => {
    const grouped = new Map<string, RoadmapDay[]>();
    for (const day of days) {
      const weekDays = grouped.get(day.week_id) ?? [];
      weekDays.push(day);
      grouped.set(day.week_id, weekDays);
    }
    for (const weekDays of grouped.values()) {
      weekDays.sort((a, b) => a.day_date.localeCompare(b.day_date));
    }
    return grouped;
  }, [days]);
  const tasksByWeekId = useMemo(() => {
    const grouped = new Map<string, Task[]>();
    for (const task of tasks) {
      if (task.roadmap_week_id) {
        const weekTasks = grouped.get(task.roadmap_week_id) ?? [];
        weekTasks.push(task);
        grouped.set(task.roadmap_week_id, weekTasks);
      }
    }
    return grouped;
  }, [tasks]);
  const tasksByDayId = useMemo(() => {
    const grouped = new Map<string, Task[]>();
    for (const task of tasks) {
      if (task.roadmap_day_id) {
        const dayTasks = grouped.get(task.roadmap_day_id) ?? [];
        dayTasks.push(task);
        grouped.set(task.roadmap_day_id, dayTasks);
      }
    }
    return grouped;
  }, [tasks]);
  const weekIds = useMemo(() => new Set(weeks.map((week) => week.id)), [weeks]);
  const allTasks = useMemo(
    () => tasks.filter((task) => task.roadmap_week_id && weekIds.has(task.roadmap_week_id)),
    [tasks, weekIds]
  );
  const hasInitialWeeks = weeks.some((week) => week.week_number >= 1 && week.week_number <= 12);

  async function getAuthenticatedClient() {
    const supabase = createClient();
    if (!supabase) {
      throw new Error("Supabase is not configured. Check the setup guide in Settings.");
    }
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user || user.id !== userId) {
      throw new Error(authError?.message ?? "Your session changed. Sign in again and retry.");
    }
    return { supabase, user };
  }

  async function initializeRoadmap() {
    const goalMinutes = Number(dailyStudyGoal);
    const revisionDay = Number(preferredRevisionDay);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(preparationStartDate) ||
      !Number.isInteger(goalMinutes) || goalMinutes < 1 || goalMinutes > 960 ||
      !Number.isInteger(revisionDay) || revisionDay < 1 || revisionDay > 7) {
      setError("Enter a valid preparation date, a daily goal from 1 to 960 minutes, and a revision weekday.");
      return;
    }
    if (weeks.length > 0 && !window.confirm(
      "Create the original 12-week roadmap using the existing roadmap content? Existing weeks and records will not be deleted or replaced."
    )) return;
    const roadmap = buildInitial12WeekRoadmap(
      preparationStartDate,
      revisionDay as 1 | 2 | 3 | 4 | 5 | 6 | 7
    );
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase } = await getAuthenticatedClient();
      const { data, error: initError } = await supabase.rpc("initialize_personal_roadmap", {
        p_start_date: preparationStartDate,
        p_daily_study_target_minutes: goalMinutes,
        p_weekly_revision_day: revisionDay,
        p_roadmap: roadmap,
        p_subjects: DEFAULT_SUBJECTS,
      });
      if (initError) {
        setError(
          `${formatSupabaseError(initError)} Apply supabase/migrations/009_personal_roadmap_generation.sql in Supabase SQL Editor before generating a personalized roadmap.`
        );
        return;
      }
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new Error("Roadmap initialization returned an invalid response.");
      }
      const result = data as Record<string, unknown>;
      if (result.initialized === true && result.weeks === 12 &&
        result.start_date === preparationStartDate &&
        result.end_date === addDays(preparationStartDate, 83) &&
        isNonNegativeInteger(result.tasks)) {
        setSuccess(`Created your 12-week roadmap with ${result.tasks} tasks. It runs ${formatDisplayDate(preparationStartDate)} through ${formatDisplayDate(addDays(preparationStartDate, 83))}.`);
      } else if (result.initialized === false) {
        setSuccess("A roadmap already exists for this account; no duplicate weeks or tasks were created.");
      } else {
        throw new Error("Roadmap initialization returned an unexpected result. Refresh and verify your roadmap.");
      }
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not initialize the roadmap.");
    } finally {
      setBusy(false);
    }
  }

  async function alignInitialRoadmapDates() {
    if (!window.confirm(
      "Align the original 12 roadmap weeks to start on January 1, 2027? Existing week/day/topic/task IDs and completion states will be kept. Reschedule history and manually rescheduled task dates will not be changed."
    )) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase } = await getAuthenticatedClient();
      const { data, error: alignmentError } = await supabase.rpc("align_initial_roadmap_dates");
      if (alignmentError) {
        throw new Error(
          `${formatSupabaseError(alignmentError)} Apply supabase/migrations/008_align_initial_roadmap_dates.sql once, then retry.`
        );
      }
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new Error("The roadmap alignment returned an invalid response. Refresh the page and retry.");
      }

      const result = data as Record<string, unknown>;
      if (result.status === "not_initialized") {
        throw new Error("Initialize the 12-week roadmap before aligning its dates.");
      }
      if (result.status === "already_aligned") {
        if (result.weeks !== 12) {
          throw new Error("The roadmap alignment returned an invalid already-aligned response. Refresh the page and retry.");
        }
        setSuccess("The original roadmap already starts on January 1, 2027.");
        router.refresh();
        return;
      }
      if (result.status === "aligned") {
        if (
          result.weeks !== 12 ||
          result.days !== 84 ||
          !isNonNegativeInteger(result.tasks_rescheduled_by_alignment) ||
          !isNonNegativeInteger(result.default_settings_updated)
        ) {
          throw new Error("The roadmap alignment returned an incomplete response. Refresh the page and verify the roadmap dates.");
        }
        setSuccess(
          `Roadmap aligned to January 1, 2027. ${result.tasks_rescheduled_by_alignment} unchanged-date planner tasks were moved with their roadmap days.`
        );
        router.refresh();
        return;
      }
      throw new Error("The roadmap alignment returned an unexpected status. Refresh the page and retry.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not align roadmap dates.");
    } finally {
      setBusy(false);
    }
  }

  function openAddTopic(day: RoadmapDay) {
    setTopicEditor({ topic: null, task: null, form: blankTopicForm(day.id) });
  }

  function openEditTopic(topic: Topic) {
    const task = tasks.find((item) => item.topic_id === topic.id) ?? null;
    const day = task?.roadmap_day_id ? daysById.get(task.roadmap_day_id) : undefined;
    setTopicEditor({
      topic,
      task,
      form: {
        dayId: day?.id ?? "",
        name: task?.title ?? topic.name,
        description: task?.description ?? topic.description,
        learningObjective: task?.learning_objective ?? topic.learning_objective,
        difficulty: topic.difficulty,
        subjectId: task?.subject_id ?? topic.subject_id ?? "",
        activitySlot: task?.activity_slot ?? ACTIVITY_SLOTS[0],
        plannedMinutes: task?.planned_duration_minutes ?? 30,
      },
    });
  }

  async function saveTopic(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!topicEditor || !topicEditor.form.name.trim() || !topicEditor.form.dayId) {
      setError("Choose a roadmap day and enter a topic name.");
      return;
    }
    if (!Number.isFinite(topicEditor.form.plannedMinutes) || topicEditor.form.plannedMinutes < 1) {
      setError("Planned duration must be at least one minute.");
      return;
    }

    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await getAuthenticatedClient();
      const targetDay = daysById.get(topicEditor.form.dayId);
      if (!targetDay) throw new Error("The selected roadmap day is no longer available.");
      const targetWeek = weeks.find((week) => week.id === targetDay.week_id);
      if (!targetWeek) throw new Error("The selected roadmap week is no longer available.");

      const selectedSubject = topicEditor.form.subjectId
        ? subjectsById.get(topicEditor.form.subjectId)
        : undefined;
      if (topicEditor.form.subjectId && !selectedSubject) {
        throw new Error("The selected subject is unavailable.");
      }
      const topicPayload = {
        subject_id: selectedSubject?.id ?? null,
        name: topicEditor.form.name.trim(),
        description: topicEditor.form.description.trim(),
        learning_objective: topicEditor.form.learningObjective.trim(),
        difficulty: topicEditor.form.difficulty,
      };
      const taskPayload = {
        subject_id: selectedSubject?.id ?? null,
        roadmap_week_id: targetWeek.id,
        roadmap_day_id: targetDay.id,
        activity_slot: topicEditor.form.activitySlot,
        title: topicPayload.name,
        description: topicPayload.description,
        learning_objective: topicPayload.learning_objective,
        scheduled_date: targetDay.day_date,
        planned_duration_minutes: Math.round(topicEditor.form.plannedMinutes),
      };

      if (topicEditor.topic) {
        const { data: updatedTopic, error: updateTopicError } = await supabase
          .from("topics")
          .update(topicPayload)
          .eq("id", topicEditor.topic.id)
          .eq("user_id", user.id)
          .select()
          .single();
        if (updateTopicError) throw new Error(formatSupabaseError(updateTopicError));

        if (topicEditor.task) {
          const { data: updatedTask, error: updateTaskError } = await supabase
            .from("tasks")
            .update(taskPayload)
            .eq("id", topicEditor.task.id)
            .eq("user_id", user.id)
            .select()
            .single();
          if (updateTaskError) {
            setTopics((current) => current.map((item) => item.id === updatedTopic.id ? updatedTopic as Topic : item));
            throw new Error(`Topic saved, but its Daily Planner task could not be updated: ${formatSupabaseError(updateTaskError)}`);
          }
          setTasks((current) => current.map((item) => item.id === updatedTask.id ? updatedTask as Task : item));
        }
        setTopics((current) => current.map((item) => item.id === updatedTopic.id ? updatedTopic as Topic : item));
        setSuccess("Topic updated.");
      } else {
        const { data: insertedTopic, error: insertTopicError } = await supabase
          .from("topics")
          .insert({ ...topicPayload, user_id: user.id })
          .select()
          .single();
        if (insertTopicError) throw new Error(formatSupabaseError(insertTopicError));

        const { data: insertedTask, error: insertTaskError } = await supabase
          .from("tasks")
          .insert({
            ...taskPayload,
            user_id: user.id,
            topic_id: insertedTopic.id,
            original_scheduled_date: targetDay.day_date,
            status: "Not Started",
          })
          .select()
          .single();
        if (insertTaskError) {
          const { error: cleanupError } = await supabase
            .from("topics")
            .delete()
            .eq("id", insertedTopic.id)
            .eq("user_id", user.id);
          throw new Error(
            `Topic was created but its Daily Planner task failed: ${formatSupabaseError(insertTaskError)}` +
              (cleanupError ? ` Cleanup also failed: ${formatSupabaseError(cleanupError)}` : "")
          );
        }

        setTopics((current) => [...current, insertedTopic as Topic]);
        setTasks((current) => [...current, insertedTask as Task]);
        setSuccess("Topic and its Daily Planner task were added.");
      }

      setTopicEditor(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save this topic.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteTopic() {
    if (!deletingTopic) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await getAuthenticatedClient();
      const linkedTasks = tasks.filter((task) => task.topic_id === deletingTopic.id);
      if (linkedTasks.length) {
        const { error: deleteTasksError } = await supabase
          .from("tasks")
          .delete()
          .eq("topic_id", deletingTopic.id)
          .eq("user_id", user.id);
        if (deleteTasksError) throw new Error(formatSupabaseError(deleteTasksError));
      }
      const { error: deleteTopicError } = await supabase
        .from("topics")
        .delete()
        .eq("id", deletingTopic.id)
        .eq("user_id", user.id);
      if (deleteTopicError) {
        setTasks((current) => current.filter((task) => !linkedTasks.some((item) => item.id === task.id)));
        throw new Error(`Planner task deleted, but topic deletion failed: ${formatSupabaseError(deleteTopicError)}`);
      }
      setTasks((current) => current.filter((task) => !linkedTasks.some((item) => item.id === task.id)));
      setTopics((current) => current.filter((topic) => topic.id !== deletingTopic.id));
      setDeletingTopic(null);
      setSuccess("Topic and its linked Daily Planner task were deleted.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete this topic.");
    } finally {
      setBusy(false);
    }
  }

  function openAddWeek() {
    const lastWeek = [...weeks].sort((a, b) => b.week_number - a.week_number)[0];
    setWeekEditor({
      title: `Week ${Math.max(12, lastWeek?.week_number ?? 12) + 1}`,
      focusSummary: "",
      startDate: lastWeek ? addDays(lastWeek.end_date, 1) : "2027-03-22",
    });
  }

  async function createFutureWeek(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!weekEditor || !weekEditor.title.trim() || !weekEditor.startDate) {
      setError("Enter a week title and start date.");
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await getAuthenticatedClient();
      const weekNumber = Math.max(12, ...weeks.map((week) => week.week_number)) + 1;
      const { data: insertedWeek, error: insertWeekError } = await supabase
        .from("roadmap_weeks")
        .insert({
          user_id: user.id,
          week_number: weekNumber,
          title: weekEditor.title.trim(),
          focus_summary: weekEditor.focusSummary.trim(),
          start_date: weekEditor.startDate,
          end_date: addDays(weekEditor.startDate, 6),
          phase: "Custom",
          is_custom: true,
        })
        .select()
        .single();
      if (insertWeekError) throw new Error(formatSupabaseError(insertWeekError));

      const dayRows = Array.from({ length: 7 }, (_, index) => {
        const dayDate = addDays(weekEditor.startDate, index);
        const dayOfWeek = ((new Date(`${dayDate}T12:00:00`).getDay() + 6) % 7) + 1;
        return {
          user_id: user.id,
          week_id: insertedWeek.id,
          day_date: dayDate,
          day_of_week: dayOfWeek,
          day_name: DAY_NAMES[dayOfWeek - 1],
          is_revision_day: dayOfWeek === Number(preferredRevisionDay),
          daily_note: dayOfWeek === Number(preferredRevisionDay)
            ? "Weekly revision and assessment."
            : "",
        };
      });
      const { data: insertedDays, error: insertDaysError } = await supabase
        .from("roadmap_days")
        .insert(dayRows)
        .select();
      if (insertDaysError) {
        const { error: cleanupError } = await supabase
          .from("roadmap_weeks")
          .delete()
          .eq("id", insertedWeek.id)
          .eq("user_id", user.id);
        throw new Error(
          `Week was created but its days failed: ${formatSupabaseError(insertDaysError)}` +
            (cleanupError ? ` Cleanup also failed: ${formatSupabaseError(cleanupError)}` : "")
        );
      }

      setWeeks((current) => [...current, insertedWeek as RoadmapWeek].sort((a, b) => a.week_number - b.week_number));
      setDays((current) => [...current, ...(insertedDays as RoadmapDay[])].sort((a, b) => a.day_date.localeCompare(b.day_date)));
      setWeekEditor(null);
      setSuccess(`Week ${weekNumber} and its seven days were added.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create the future week.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteCustomWeek() {
    if (!deletingWeek) return;
    if (!deletingWeek.is_custom || deletingWeek.week_number <= 12) {
      setDeleteWeekError("Only custom weeks after Week 12 can be deleted.");
      return;
    }

    setBusy(true);
    setDeleteWeekError(null);
    setError(null);
    setSuccess(null);
    try {
      const { supabase } = await getAuthenticatedClient();
      const { data, error: deleteError } = await supabase.rpc(
        "delete_custom_roadmap_week",
        { p_week_id: deletingWeek.id }
      );
      if (deleteError) {
        if (
          deleteError.code === "PGRST202" ||
          deleteError.message.toLowerCase().includes("could not find the function")
        ) {
          throw new Error(
            "The database delete function is missing. Apply supabase/migrations/004_delete_custom_roadmap_week.sql in your Supabase project, then retry."
          );
        }
        throw new Error(
          formatSupabaseError(deleteError)
        );
      }

      const result = data as {
        deleted?: boolean;
        week_number?: number;
        deleted_tasks?: number;
        deleted_topics?: number;
        deleted_topic_ids?: string[];
      } | null;
      if (!result?.deleted) {
        throw new Error("The selected week was not deleted. Refresh and try again.");
      }

      const weekId = deletingWeek.id;
      const removedDays = days.filter((day) => day.week_id === weekId);
      const removedTasks = tasks.filter((task) => task.roadmap_week_id === weekId);
      const topicIds = new Set(result.deleted_topic_ids ?? []);
      setWeeks((current) => current.filter((week) => week.id !== weekId));
      setDays((current) => current.filter((day) => day.week_id !== weekId));
      setTasks((current) => current.filter((task) => task.roadmap_week_id !== weekId));
      setTopics((current) => current.filter((topic) => !topicIds.has(topic.id)));
      setDeletingWeek(null);
      setSuccess(
        `Deleted custom Week ${result.week_number ?? deletingWeek.week_number}, ${removedDays.length} days, ${result.deleted_tasks ?? removedTasks.length} tasks, and ${result.deleted_topics ?? topicIds.size} topics.`
      );
    } catch (caught) {
      setDeleteWeekError(caught instanceof Error ? caught.message : "Could not delete the custom week.");
    } finally {
      setBusy(false);
    }
  }

  if (!isConfigured) {
    return (
      <EmptyState
        icon={<MapIcon className="h-5 w-5" />}
        title="Supabase credentials required"
        description="Configure Supabase in Settings to initialize and save your roadmap."
        action={<Link className="text-sm text-teal-300 underline" href="/settings#supabase-setup">Open setup guide</Link>}
      />
    );
  }

  if (!userId) {
    return (
      <EmptyState
        icon={<AlertCircle className="h-5 w-5 text-amber-400" />}
        title="Please sign in to access your roadmap"
        description="Your roadmap is private to your authenticated Supabase account."
        action={<Link className="text-sm text-teal-300 underline" href="/login?redirectedFrom=/roadmap">Sign in</Link>}
      />
    );
  }

  const officialStartDate = initialSettings?.roadmap_start_date ?? DEFAULT_ROADMAP_START_DATE;
  const preparationStarted = getTodayString() >= officialStartDate;
  const completedTasks = preparationStarted
    ? allTasks.filter((task) => isOfficialCompletion(task, officialStartDate)).length
    : 0;
  const completion = allTasks.length ? Math.round((completedTasks / allTasks.length) * 100) : 0;
  const originalWeeks = weeks.filter((week) => !week.is_custom && week.week_number >= 1 && week.week_number <= 12);
  const needsDateAlignment = officialStartDate === DEFAULT_ROADMAP_START_DATE &&
    originalWeeks.length === 12 && originalWeeks.every(
    (week) =>
      week.start_date === addDays(LEGACY_ROADMAP_START_DATE, (week.week_number - 1) * 7) &&
      week.end_date === addDays(LEGACY_ROADMAP_START_DATE, (week.week_number - 1) * 7 + 6)
  );

  return (
    <div className="space-y-5">
      {error && <Notice kind="error" onDismiss={() => setError(null)}>{error}</Notice>}
      {success && <Notice kind="success" onDismiss={() => setSuccess(null)}>{success}</Notice>}

      {needsDateAlignment && (
        <Card>
          <CardContent className="flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Update the existing roadmap dates</h2>
              <p className="mt-1 text-xs leading-relaxed text-[#8ba2be]">
                The original plan starts December 28, 2026. Align its 12 weeks to January 1–March 25, 2027 without deleting records or resetting progress. The update preserves Sunday revision days and leaves reschedule history untouched.
              </p>
            </div>
            <Button className="shrink-0" onClick={alignInitialRoadmapDates} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarDays className="h-4 w-4" />}
              Align dates
            </Button>
          </CardContent>
        </Card>
      )}

      {hasInitialWeeks && (
        <div className="grid gap-3 sm:grid-cols-3">
          <SummaryCard label="Roadmap weeks" value={String(weeks.length)} />
          <SummaryCard label="Tasks completed" value={preparationStarted ? `${completedTasks} / ${allTasks.length}` : `Starts ${formatDisplayDate(officialStartDate)} · ${allTasks.length} planned`} />
          <SummaryCard label="Overall completion" value={preparationStarted ? `${completion}%` : "Not started"} />
        </div>
      )}

      {!hasInitialWeeks && !initialError && (
        <Card>
          <CardHeader>
            <CardTitle>{weeks.length > 0 ? "Set up your 12-week plan" : "Welcome — plan your preparation"}</CardTitle>
            <p className="text-sm text-[#8ba2be]">
              Choose your start date and study preferences. The existing roadmap curriculum is retained; generation creates exactly 12 weeks and 84 days without replacing existing records.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="space-y-1.5 text-xs text-slate-300">
                <span className="block font-medium">Preparation Start Date</span>
                <input
                  type="date"
                  required
                  value={preparationStartDate}
                  onChange={(event) => setPreparationStartDate(event.target.value)}
                  className="w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="space-y-1.5 text-xs text-slate-300">
                <span className="block font-medium">Duration</span>
                <input
                  value="12 weeks · 84 days"
                  readOnly
                  className="w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 py-2 text-sm text-slate-300"
                />
              </label>
              <label className="space-y-1.5 text-xs text-slate-300">
                <span className="block font-medium">Daily Study Goal (minutes)</span>
                <input
                  type="number"
                  min={1}
                  max={960}
                  step={5}
                  required
                  value={dailyStudyGoal}
                  onChange={(event) => setDailyStudyGoal(event.target.value)}
                  className="w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="space-y-1.5 text-xs text-slate-300">
                <span className="block font-medium">Preferred Revision Day</span>
                <select
                  value={preferredRevisionDay}
                  onChange={(event) => setPreferredRevisionDay(event.target.value)}
                  className="w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 py-2 text-sm text-white"
                >
                  {DAY_NAMES.map((day, index) => <option key={day} value={index + 1}>{day}</option>)}
                </select>
              </label>
            </div>
            <p className="text-xs text-[#8ba2be]">
              Day 1 starts exactly on {formatDisplayDate(preparationStartDate, { month: "long", day: "numeric", year: "numeric" })}. The final date is {formatDisplayDate(addDays(preparationStartDate, 83), { month: "long", day: "numeric", year: "numeric" })}. Dates use Asia/Kolkata.
            </p>
            <Button onClick={initializeRoadmap} disabled={busy || !userId}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Confirm and Generate Roadmap
            </Button>
          </CardContent>
        </Card>
      )}

      {weeks.length > 0 && (
        <div className="space-y-3">
          {weeks.map((week) => {
            const weekDays = daysByWeekId.get(week.id) ?? [];
            const weekTasks = tasksByWeekId.get(week.id) ?? [];
            const weekCompleted = preparationStarted
              ? weekTasks.filter((task) => isOfficialCompletion(task, officialStartDate)).length
              : 0;
            const weekPercent = weekTasks.length ? Math.round((weekCompleted / weekTasks.length) * 100) : 0;
            return (
              <details key={week.id} className="group overflow-hidden rounded-xl border border-[#1c324f] bg-[#0f2036]" open={week.week_number === 1}>
                <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
                  <ChevronDown className="h-4 w-4 shrink-0 text-teal-300 transition-transform group-open:rotate-180" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-white">{week.title}</h2>
                      <Badge variant={week.is_custom ? "sky" : "teal"}>{week.is_custom ? "Custom" : `Week ${week.week_number}`}</Badge>
                      <Badge variant="default">{week.phase}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-[#8ba2be]">
                      {formatDisplayDate(week.start_date)} – {formatDisplayDate(week.end_date)}
                      {week.focus_summary ? ` · ${week.focus_summary}` : ""}
                    </p>
                  </div>
                  <div className="w-full text-xs text-[#8ba2be] sm:w-auto sm:text-right">
                    <span className="font-medium text-slate-200">{preparationStarted ? `${weekCompleted}/${weekTasks.length} tasks` : `${weekTasks.length} tasks planned`}</span>
                    {preparationStarted && <span className="ml-2">{weekPercent}%</span>}
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#1c324f] sm:w-32">
                      <div className="h-full rounded-full bg-teal-400" style={{ width: `${weekPercent}%` }} />
                    </div>
                  </div>
                </summary>
                <div className="space-y-3 border-t border-[#1c324f] p-3 sm:p-4">
                  {week.is_custom && week.week_number > 12 && (
                    <div className="flex justify-end">
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => {
                          setDeleteWeekError(null);
                          setDeletingWeek(week);
                        }}
                        disabled={busy}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete Week
                      </Button>
                    </div>
                  )}
                  {weekDays.map((day) => {
                    const dayTasks = [...(tasksByDayId.get(day.id) ?? [])]
                      .sort((a, b) => a.sort_order - b.sort_order);
                    return (
                      <section key={day.id} className="rounded-lg border border-[#1c324f] bg-[#0b1829] p-3">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-medium text-white">
                              Day {diffDays(week.start_date, day.day_date) + 1}
                              {day.is_revision_day && <Badge className="ml-2" variant="amber">Revision & test</Badge>}
                            </h3>
                            <p className="mt-0.5 text-xs text-[#8ba2be]">
                              {day.day_name} · {formatDisplayDate(day.day_date, { month: "long", day: "numeric", year: "numeric" })}
                            </p>
                            {day.daily_note && <p className="mt-1 text-xs text-slate-300">{day.daily_note}</p>}
                          </div>
                          <Button variant="outline" size="sm" onClick={() => openAddTopic(day)} disabled={busy}>
                            <Plus className="h-3.5 w-3.5" /> Add topic
                          </Button>
                        </div>
                        {dayTasks.length ? (
                          <ul className="space-y-2">
                            {dayTasks.map((task) => {
                              const topic = task.topic_id ? topicsById.get(task.topic_id) : undefined;
                              const subject = task.subject_id ? subjectsById.get(task.subject_id) : undefined;
                              const officiallyCompleted = isOfficialCompletion(task, officialStartDate);
                              const completedDuringTesting = task.status === "Completed" && !officiallyCompleted;
                              return (
                                <li key={task.id} className="flex flex-col gap-2 rounded-md border border-[#1c324f] bg-[#0f2036] p-3 sm:flex-row sm:items-start">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className={`text-sm ${officiallyCompleted ? "text-[#8ba2be] line-through" : "text-slate-100"}`}>
                                        {task.title}
                                      </span>
                                      <Badge variant={officiallyCompleted ? "emerald" : completedDuringTesting ? "amber" : "default"}>
                                        {completedDuringTesting ? "Completed during testing" : task.status}
                                      </Badge>
                                      {subject && <Badge variant="sky">{subject.name}</Badge>}
                                    </div>
                                    <p className="mt-1 text-xs text-[#8ba2be]">{task.learning_objective || task.description}</p>
                                    <p className="mt-1 text-[11px] text-[#647f9f]">{task.activity_slot} · {task.planned_duration_minutes} min</p>
                                  </div>
                                  <div className="flex shrink-0 flex-wrap items-center gap-1">
                                    {topic && (
                                      <>
                                        <Button variant="ghost" size="sm" onClick={() => openEditTopic(topic)} disabled={busy}>Edit</Button>
                                        <Button variant="ghost" size="sm" className="text-rose-300 hover:text-rose-200" onClick={() => setDeletingTopic(topic)} disabled={busy} aria-label={`Delete ${topic.name}`}>
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </Button>
                                      </>
                                    )}
                                    <Link
                                      href={`/planner?date=${encodeURIComponent(day.day_date)}`}
                                      className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-teal-300 hover:bg-[#142944]"
                                    >
                                      <ExternalLink className="h-3.5 w-3.5" /> Planner
                                    </Link>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        ) : (
                          <p className="rounded-md border border-dashed border-[#29466b] p-3 text-center text-xs text-[#8ba2be]">No topics for this day yet.</p>
                        )}
                      </section>
                    );
                  })}
                  {!weekDays.length && <p className="text-sm text-amber-200">This week has no roadmap days yet.</p>}
                </div>
              </details>
            );
          })}
        </div>
      )}

      {hasInitialWeeks && (
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2"><CalendarDays className="h-4 w-4 text-teal-300" /> Extend your roadmap</span>
              <Button variant="outline" size="sm" onClick={openAddWeek} disabled={busy}>
                <Plus className="h-3.5 w-3.5" /> Add Week {Math.max(12, ...weeks.map((week) => week.week_number)) + 1}
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[#8ba2be]">New weeks start with seven empty days. Add your own topics without changing the existing 12-week plan.</CardContent>
        </Card>
      )}

      {topicEditor && (
        <Modal title={topicEditor.topic ? "Edit topic" : "Add roadmap topic"} onClose={() => setTopicEditor(null)}>
          <form onSubmit={saveTopic} className="space-y-3">
            <Field label="Topic title">
              <input required value={topicEditor.form.name} onChange={(event) => setTopicEditor({ ...topicEditor, form: { ...topicEditor.form, name: event.target.value } })} className={inputClass} />
            </Field>
            <Field label="Roadmap day">
              <select value={topicEditor.form.dayId} onChange={(event) => setTopicEditor({ ...topicEditor, form: { ...topicEditor.form, dayId: event.target.value } })} className={inputClass}>
                {weeks.map((week) => (
                  <optgroup key={week.id} label={`Week ${week.week_number} · ${week.title}`}>
                    {days.filter((day) => day.week_id === week.id).map((day) => (
                      <option key={day.id} value={day.id}>{day.day_name} · {formatDisplayDate(day.day_date)}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </Field>
            <Field label="Subject">
              <select value={topicEditor.form.subjectId} onChange={(event) => setTopicEditor({ ...topicEditor, form: { ...topicEditor.form, subjectId: event.target.value } })} className={inputClass}>
                <option value="">Unassigned</option>
                {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
              </select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Activity slot">
                <select value={topicEditor.form.activitySlot} onChange={(event) => setTopicEditor({ ...topicEditor, form: { ...topicEditor.form, activitySlot: event.target.value } })} className={inputClass}>
                  {ACTIVITY_SLOTS.map((slot) => <option key={slot}>{slot}</option>)}
                </select>
              </Field>
              <Field label="Planned minutes">
                <input type="number" min={1} required value={topicEditor.form.plannedMinutes} onChange={(event) => setTopicEditor({ ...topicEditor, form: { ...topicEditor.form, plannedMinutes: Number(event.target.value) } })} className={inputClass} />
              </Field>
            </div>
            <Field label="Difficulty">
              <select value={topicEditor.form.difficulty} onChange={(event) => setTopicEditor({ ...topicEditor, form: { ...topicEditor.form, difficulty: event.target.value as Topic["difficulty"] } })} className={inputClass}>
                <option>Beginner</option><option>Intermediate</option><option>Advanced</option>
              </select>
            </Field>
            <Field label="Description">
              <textarea rows={2} value={topicEditor.form.description} onChange={(event) => setTopicEditor({ ...topicEditor, form: { ...topicEditor.form, description: event.target.value } })} className={inputClass} />
            </Field>
            <Field label="Learning objective">
              <textarea rows={2} value={topicEditor.form.learningObjective} onChange={(event) => setTopicEditor({ ...topicEditor, form: { ...topicEditor.form, learningObjective: event.target.value } })} className={inputClass} />
            </Field>
            <div className="flex justify-end gap-2 border-t border-[#1c324f] pt-3">
              <Button type="button" variant="ghost" onClick={() => setTopicEditor(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{topicEditor.topic ? "Save topic" : "Add topic"}</Button>
            </div>
          </form>
        </Modal>
      )}

      {weekEditor && (
        <Modal title="Add a future week" onClose={() => setWeekEditor(null)}>
          <form onSubmit={createFutureWeek} className="space-y-3">
            <Field label="Week title">
              <input required value={weekEditor.title} onChange={(event) => setWeekEditor({ ...weekEditor, title: event.target.value })} className={inputClass} />
            </Field>
            <Field label="Focus summary (optional)">
              <textarea rows={2} value={weekEditor.focusSummary} onChange={(event) => setWeekEditor({ ...weekEditor, focusSummary: event.target.value })} className={inputClass} />
            </Field>
            <Field label="Start date">
              <input required type="date" value={weekEditor.startDate} onChange={(event) => setWeekEditor({ ...weekEditor, startDate: event.target.value })} className={inputClass} />
            </Field>
            <div className="flex justify-end gap-2 border-t border-[#1c324f] pt-3">
              <Button type="button" variant="ghost" onClick={() => setWeekEditor(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Create week</Button>
            </div>
          </form>
        </Modal>
      )}

      {deletingTopic && (
        <Modal title="Delete topic?" onClose={() => setDeletingTopic(null)}>
          <p className="text-sm text-[#8ba2be]">
            Delete <span className="font-medium text-white">{deletingTopic.name}</span> and its linked Daily Planner task? This cannot be undone.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeletingTopic(null)} disabled={busy}>Cancel</Button>
            <Button variant="danger" onClick={deleteTopic} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Delete topic</Button>
          </div>
        </Modal>
      )}

      {deletingWeek && (
        <Modal
          title="Delete custom week?"
          onClose={() => {
            if (!busy) {
              setDeleteWeekError(null);
              setDeletingWeek(null);
            }
          }}
        >
          {deleteWeekError && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs leading-relaxed text-rose-200"
            >
              {deleteWeekError}
            </div>
          )}
          <p className="text-sm text-[#8ba2be]">
            Permanently delete custom Week {deletingWeek.week_number}{" "}
            <span className="font-medium text-white">({deletingWeek.title})</span>,
            its roadmap days, linked roadmap tasks, and topics used only by those tasks?
            Original Weeks 1–12 cannot be deleted here. Planner tasks not linked to this
            week will not be deleted. Linked task reschedule history and topic revision
            entries are also removed by the database relationships.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                setDeleteWeekError(null);
                setDeletingWeek(null);
              }}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button variant="danger" onClick={deleteCustomWeek} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Delete Week
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

const inputClass = "h-10 w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white focus:border-teal-400 focus:outline-none";

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <Card><CardContent className="p-4"><p className="text-xs text-[#8ba2be]">{label}</p><p className="mt-1 text-xl font-semibold text-white">{value}</p></CardContent></Card>
  );
}

function Notice({ kind, children, onDismiss }: { kind: "error" | "success"; children: React.ReactNode; onDismiss?: () => void }) {
  const success = kind === "success";
  return (
    <div className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${success ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200" : "border-rose-500/35 bg-rose-500/10 text-rose-200"}`}>
      <span className="flex items-start gap-2"><AlertCircle className={`mt-0.5 h-4 w-4 shrink-0 ${success ? "text-emerald-400" : "text-rose-400"}`} />{children}</span>
      {onDismiss && <button type="button" onClick={onDismiss} aria-label="Dismiss message"><X className="h-4 w-4" /></button>}
    </div>
  );
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div role="dialog" aria-modal="true" aria-label={title} className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#1c324f] bg-[#0f2036] p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between border-b border-[#1c324f] pb-3">
          <h2 className="text-base font-semibold text-white">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close dialog" className="rounded p-1 text-[#8ba2be] hover:bg-[#142944]"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-300">{label}</span>{children}</label>;
}
