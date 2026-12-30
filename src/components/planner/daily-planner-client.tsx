"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Calendar,
  CalendarArrowUp,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { DEFAULT_DAILY_ALLOCATION } from "@/lib/constants/defaults";
import { createClient } from "@/lib/supabase/client";
import {
  formatSupabaseError,
  isInvalidRefreshTokenError,
} from "@/lib/supabase/errors";
import {
  addDays,
  formatDisplayDate,
  formatMinutes,
  getTodayString,
} from "@/lib/utils/dates";
import type { Subject, Task, TaskStatus } from "@/types/database";

const ACTIVITY_SLOTS = [
  ...DEFAULT_DAILY_ALLOCATION.map((a) => a.slot),
  "Revision & Testing",
];

const TASK_STATUSES: TaskStatus[] = [
  "Not Started",
  "In Progress",
  "Completed",
  "Pending",
  "Needs Revision",
];

const STATUS_BADGE_VARIANT: Record<
  TaskStatus,
  "default" | "teal" | "amber" | "rose" | "sky" | "emerald"
> = {
  "Not Started": "default",
  "In Progress": "sky",
  Completed: "emerald",
  Pending: "amber",
  "Needs Revision": "rose",
};

const PRIORITY_LABELS: Record<1 | 2 | 3, { label: string; variant: "rose" | "default" | "sky" }> = {
  1: { label: "High / Foundational", variant: "rose" },
  2: { label: "Normal", variant: "default" },
  3: { label: "Low", variant: "sky" },
};

interface DailyPlannerClientProps {
  isConfigured: boolean;
  isAuthenticated: boolean;
  initialUserId: string | null;
  initialTasks: Task[];
  preparationStartDate: string;
  dailyStudyTargetMinutes: number;
  preStartRescheduledTaskIds: string[];
  unclassifiedRescheduleTaskIds: string[];
  rescheduleHistoryWarning: string | null;
  initialSubjects: Subject[];
  initialError: string | null;
  todayStr: string;
}

interface TaskFormState {
  title: string;
  activity_slot: string;
  subject_id: string;
  scheduled_date: string;
  planned_duration_minutes: number;
  actual_duration_minutes: number;
  priority: 1 | 2 | 3;
  status: TaskStatus;
  learning_objective: string;
  description: string;
  notes: string;
}

function getDefaultFormState(selectedDate: string): TaskFormState {
  return {
    title: "",
    activity_slot: ACTIVITY_SLOTS[0],
    subject_id: "",
    scheduled_date: selectedDate,
    planned_duration_minutes: 40,
    actual_duration_minutes: 0,
    priority: 2,
    status: "Not Started",
    learning_objective: "",
    description: "",
    notes: "",
  };
}

export function DailyPlannerClient({
  isConfigured,
  isAuthenticated,
  initialUserId,
  initialTasks,
  preparationStartDate,
  dailyStudyTargetMinutes,
  preStartRescheduledTaskIds,
  unclassifiedRescheduleTaskIds,
  rescheduleHistoryWarning,
  initialSubjects,
  initialError,
  todayStr,
}: DailyPlannerClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [bannerError, setBannerError] = useState<string | null>(initialError);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const preStartRescheduledIds = useMemo(() => new Set(preStartRescheduledTaskIds), [preStartRescheduledTaskIds]);
  const unclassifiedRescheduleIds = useMemo(() => new Set(unclassifiedRescheduleTaskIds), [unclassifiedRescheduleTaskIds]);
  const isOfficialDate = selectedDate >= preparationStartDate;
  const preparationStartInstant = Date.parse(`${preparationStartDate}T00:00:00+05:30`);

  // Task create/edit modal state
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [formState, setFormState] = useState<TaskFormState>(() =>
    getDefaultFormState(todayStr)
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Reschedule modal state
  const [reschedulingTask, setReschedulingTask] = useState<Task | null>(null);
  const [newScheduleDate, setNewScheduleDate] = useState<string>(() =>
    addDays(todayStr, 1)
  );
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  const [rescheduling, setRescheduling] = useState(false);

  // Delete confirmation state
  const [deletingTask, setDeletingTask] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Inline busy state per task ID
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  const subjectsById = useMemo(() => {
    const map = new Map<string, Subject>();
    for (const s of initialSubjects) {
      map.set(s.id, s);
    }
    return map;
  }, [initialSubjects]);

  // Auto-open Add Task form when arriving via Dashboard's "Add Task" (?new=1)
  useEffect(() => {
    if (searchParams.get("new") === "1" && isConfigured) {
      setEditingTask(null);
      setFormState(getDefaultFormState(selectedDate));
      setFormError(null);
      setTaskModalOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, isConfigured]);

  useEffect(() => {
    const requestedDate = searchParams.get("date");
    if (requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) {
      setSelectedDate(requestedDate);
    }
  }, [searchParams]);

  const scheduledDayTasks = useMemo(
    () => tasks
      .filter((task) => task.scheduled_date === selectedDate)
      .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at)),
    [tasks, selectedDate]
  );
  const preStartDayTasks = isOfficialDate
    ? scheduledDayTasks.filter((task) => preStartRescheduledIds.has(task.id))
    : [];
  const unclassifiedDayTasks = isOfficialDate
    ? scheduledDayTasks.filter((task) => unclassifiedRescheduleIds.has(task.id))
    : [];
  const dayTasks = isOfficialDate
    ? scheduledDayTasks.filter((task) =>
        !preStartRescheduledIds.has(task.id) && !unclassifiedRescheduleIds.has(task.id)
      )
    : scheduledDayTasks;

  const overdueTasks = useMemo(
    () =>
      tasks
        .filter((task) =>
          task.scheduled_date >= preparationStartDate &&
          task.scheduled_date < todayStr &&
          !preStartRescheduledIds.has(task.id) &&
          !unclassifiedRescheduleIds.has(task.id) &&
          !(task.status === "Completed" && task.completed_at !== null &&
            Date.parse(task.completed_at) >= preparationStartInstant)
        )
        .sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date) || a.priority - b.priority),
    [tasks, todayStr, preparationStartDate, preparationStartInstant, preStartRescheduledIds, unclassifiedRescheduleIds]
  );

  const daySummary = useMemo(() => {
    const total = dayTasks.length;
    const completed = dayTasks.filter((task) =>
      task.status === "Completed" &&
      task.completed_at !== null &&
      Date.parse(task.completed_at) >= preparationStartInstant
    ).length;
    const plannedMinutes = dayTasks.reduce(
      (sum, t) => sum + (t.planned_duration_minutes || 0),
      0
    );
    const actualMinutes = dayTasks.reduce(
      (sum, task) => sum + (
        !isOfficialDate ||
        (task.status === "Completed" && task.completed_at !== null &&
          Date.parse(task.completed_at) >= preparationStartInstant)
          ? task.actual_duration_minutes || 0
          : 0
      ),
      0
    );
    return { total, completed, plannedMinutes, actualMinutes };
  }, [dayTasks, isOfficialDate, preparationStartInstant]);

  function openCreateModal(defaultSlot?: string) {
    setEditingTask(null);
    const base = getDefaultFormState(selectedDate);
    if (defaultSlot) {
      base.activity_slot = defaultSlot;
      const alloc = DEFAULT_DAILY_ALLOCATION.find((a) => a.slot === defaultSlot);
      if (alloc) base.planned_duration_minutes = alloc.durationMinutes;
    }
    setFormState(base);
    setFormError(null);
    setBannerSuccess(null);
    setTaskModalOpen(true);
  }

  function openEditModal(task: Task) {
    setEditingTask(task);
    setFormState({
      title: task.title,
      activity_slot: task.activity_slot,
      subject_id: task.subject_id ?? "",
      scheduled_date: task.scheduled_date,
      planned_duration_minutes: task.planned_duration_minutes,
      actual_duration_minutes: task.actual_duration_minutes,
      priority: task.priority,
      status: task.status,
      learning_objective: task.learning_objective,
      description: task.description,
      notes: task.notes,
    });
    setFormError(null);
    setBannerSuccess(null);
    setTaskModalOpen(true);
  }

  function closeTaskModal() {
    setTaskModalOpen(false);
    setEditingTask(null);
    setFormError(null);
    if (searchParams.get("new") === "1") {
      router.replace("/planner", { scroll: false });
    }
  }

  function openRescheduleModal(task: Task) {
    setReschedulingTask(task);
    setNewScheduleDate(addDays(getTodayString(), 1));
    setRescheduleReason("");
    setRescheduleError(null);
  }

  async function requireAuthenticatedClient() {
    const supabase = createClient();
    if (!supabase) {
      throw new Error(
        "Supabase environment variables are not configured. Check .env.local."
      );
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError && isInvalidRefreshTokenError(authError)) {
      await supabase.auth.signOut({ scope: "local" });
      router.push("/login?error=session_expired&redirectedFrom=/planner");
      throw new Error("Your session expired. Redirecting to sign in...");
    }

    if (authError || !user) {
      throw new Error(
        authError?.message
          ? `Authentication error: ${authError.message}`
          : "Your session has expired or you are not signed in. Please sign in at /login and try again."
      );
    }

    return { supabase, user };
  }

  async function handleSaveTask(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setBannerSuccess(null);

    const trimmedTitle = formState.title.trim();
    if (!trimmedTitle) {
      setFormError("Please enter a task title.");
      return;
    }
    if (!formState.scheduled_date) {
      setFormError("Please select a scheduled date.");
      return;
    }
    if (!Number.isFinite(formState.planned_duration_minutes) || formState.planned_duration_minutes <= 0) {
      setFormError("Planned duration must be greater than 0 minutes.");
      return;
    }
    if (!Number.isFinite(formState.actual_duration_minutes) || formState.actual_duration_minutes < 0) {
      setFormError("Actual time spent cannot be negative.");
      return;
    }
    if (formState.subject_id && !subjectsById.has(formState.subject_id)) {
      setFormError("Selected subject is invalid or does not belong to your account.");
      return;
    }

    setSaving(true);
    try {
      const { supabase, user } = await requireAuthenticatedClient();

      if (editingTask) {
        const completedAt =
          formState.status === "Completed"
            ? editingTask.completed_at ?? new Date().toISOString()
            : null;

        const { data, error } = await supabase
          .from("tasks")
          .update({
            title: trimmedTitle,
            activity_slot: formState.activity_slot,
            subject_id: formState.subject_id || null,
            scheduled_date: formState.scheduled_date,
            planned_duration_minutes: Math.round(formState.planned_duration_minutes),
            actual_duration_minutes: Math.round(formState.actual_duration_minutes),
            priority: formState.priority,
            status: formState.status,
            learning_objective: formState.learning_objective.trim(),
            description: formState.description.trim(),
            notes: formState.notes.trim(),
            completed_at: completedAt,
          })
          .eq("id", editingTask.id)
          .eq("user_id", user.id)
          .select()
          .single();

        if (error) {
          setFormError(formatSupabaseError(error));
          return;
        }

        setTasks((prev) =>
          prev.map((t) => (t.id === editingTask.id ? (data as Task) : t))
        );
        setSelectedDate(formState.scheduled_date);
        setBannerSuccess(`Updated task "${trimmedTitle}".`);
      } else {
        const { data, error } = await supabase
          .from("tasks")
          .insert({
            user_id: user.id,
            title: trimmedTitle,
            activity_slot: formState.activity_slot,
            subject_id: formState.subject_id || null,
            original_scheduled_date: formState.scheduled_date,
            scheduled_date: formState.scheduled_date,
            planned_duration_minutes: Math.round(formState.planned_duration_minutes),
            actual_duration_minutes: Math.round(formState.actual_duration_minutes),
            priority: formState.priority,
            status: formState.status,
            learning_objective: formState.learning_objective.trim(),
            description: formState.description.trim(),
            notes: formState.notes.trim(),
            completed_at:
              formState.status === "Completed" ? new Date().toISOString() : null,
          })
          .select()
          .single();

        if (error) {
          setFormError(formatSupabaseError(error));
          return;
        }

        setTasks((prev) => [...prev, data as Task]);
        setSelectedDate(formState.scheduled_date);
        setBannerSuccess(`Added task "${trimmedTitle}" to ${formatDisplayDate(formState.scheduled_date)}.`);
      }

      closeTaskModal();
      router.refresh();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to save task. Please retry."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(task: Task, newStatus: TaskStatus) {
    setBannerError(null);
    setBannerSuccess(null);
    setBusyTaskId(task.id);

    try {
      const { supabase, user } = await requireAuthenticatedClient();
      const completedAt =
        newStatus === "Completed"
          ? task.completed_at ?? new Date().toISOString()
          : null;

      const { data, error } = await supabase
        .from("tasks")
        .update({ status: newStatus, completed_at: completedAt })
        .eq("id", task.id)
        .eq("user_id", user.id)
        .select()
        .single();

      if (error) {
        setBannerError(formatSupabaseError(error));
        return;
      }

      setTasks((prev) => prev.map((t) => (t.id === task.id ? (data as Task) : t)));
      setBannerSuccess(`Marked "${task.title}" as ${newStatus}.`);
      router.refresh();
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : "Failed to update task status."
      );
    } finally {
      setBusyTaskId(null);
    }
  }

  async function handleConfirmReschedule(e: React.FormEvent) {
    e.preventDefault();
    if (!reschedulingTask) return;
    setRescheduleError(null);

    if (!newScheduleDate) {
      setRescheduleError("Please choose a new date.");
      return;
    }

    setRescheduling(true);
    try {
      const { supabase, user } = await requireAuthenticatedClient();

      // Update task while strictly preserving original_scheduled_date
      const { data: updatedTask, error: updateError } = await supabase
        .from("tasks")
        .update({
          scheduled_date: newScheduleDate,
          reschedule_count: (reschedulingTask.reschedule_count || 0) + 1,
          status:
            reschedulingTask.status === "Completed"
              ? "Completed"
              : "Pending",
        })
        .eq("id", reschedulingTask.id)
        .eq("user_id", user.id)
        .select()
        .single();

      if (updateError) {
        setRescheduleError(formatSupabaseError(updateError));
        return;
      }

      // Record reschedule audit trail
      const { error: historyError } = await supabase
        .from("task_reschedule_history")
        .insert({
          user_id: user.id,
          task_id: reschedulingTask.id,
          original_date: reschedulingTask.original_scheduled_date,
          previous_scheduled_date: reschedulingTask.scheduled_date,
          new_scheduled_date: newScheduleDate,
          reason: rescheduleReason.trim(),
        });

      setTasks((prev) =>
        prev.map((t) => (t.id === reschedulingTask.id ? (updatedTask as Task) : t))
      );

      if (historyError) {
        setBannerError(
          `Task rescheduled, but could not save reschedule history: ${formatSupabaseError(historyError)}`
        );
      } else {
        setBannerSuccess(
          `Rescheduled "${reschedulingTask.title}" to ${formatDisplayDate(newScheduleDate)} (original date ${formatDisplayDate(reschedulingTask.original_scheduled_date)} preserved).`
        );
      }

      setReschedulingTask(null);
      router.refresh();
    } catch (err) {
      setRescheduleError(
        err instanceof Error ? err.message : "Failed to reschedule task."
      );
    } finally {
      setRescheduling(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingTask) return;
    setDeleting(true);
    setBannerError(null);
    setBannerSuccess(null);

    try {
      const { supabase, user } = await requireAuthenticatedClient();
      const { error } = await supabase
        .from("tasks")
        .delete()
        .eq("id", deletingTask.id)
        .eq("user_id", user.id);

      if (error) {
        setBannerError(formatSupabaseError(error));
        return;
      }

      setTasks((prev) => prev.filter((t) => t.id !== deletingTask.id));
      setBannerSuccess(`Deleted task "${deletingTask.title}".`);
      setDeletingTask(null);
      router.refresh();
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : "Failed to delete task."
      );
    } finally {
      setDeleting(false);
    }
  }

  if (!isConfigured) {
    return (
      <EmptyState
        icon={<Calendar className="h-5 w-5" />}
        title="Supabase credentials required"
        description="Configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local to use the Daily Planner."
        action={
          <Link
            href="/settings#supabase-setup"
            className="inline-flex h-9 items-center rounded-lg bg-amber-500/20 px-4 text-xs font-semibold text-amber-200 border border-amber-500/40 hover:bg-amber-500/30"
          >
            Open Setup Guide
          </Link>
        }
      />
    );
  }

  if (!isAuthenticated || !initialUserId) {
    return (
      <EmptyState
        icon={<AlertCircle className="h-5 w-5 text-amber-400" />}
        title="Please sign in to access your Daily Planner"
        description="Supabase is configured and connected, but no active user session was found. Sign in to load and save your tasks securely."
        action={
          <Link
            href="/login?redirectedFrom=/planner"
            className="inline-flex h-9 items-center rounded-lg bg-teal-500 px-4 text-xs font-semibold text-[#050c16] hover:bg-teal-400"
          >
            Sign In
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Feedback banners */}
      {bannerError && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{bannerError}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            className="text-rose-300 hover:text-white cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {bannerSuccess && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>{bannerSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerSuccess(null)}
            className="text-emerald-300 hover:text-white cursor-pointer"
            aria-label="Dismiss notice"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {!isOfficialDate && (
        <div role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
          This is setup/testing activity before {formatDisplayDate(preparationStartDate, { month: "long", day: "numeric", year: "numeric" })}. Records remain available but are not included in official preparation totals.
        </div>
      )}
      {rescheduleHistoryWarning && (
        <div role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
          {rescheduleHistoryWarning}
        </div>
      )}

      {/* Top Date Toolbar & Add Task CTA */}
      <Card>
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              onClick={() => setSelectedDate((d) => addDays(d, -1))}
              aria-label="Previous day"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              aria-label="Select date"
              className="h-9 rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-xs font-medium text-white focus:border-teal-400 focus:outline-none"
            />
            <Button
              variant="outline"
              size="icon"
              onClick={() => setSelectedDate((d) => addDays(d, 1))}
              aria-label="Next day"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSelectedDate(todayStr)}
            >
              Today
            </Button>
            <span className="ml-1 text-xs text-[#8ba2be]">
              {formatDisplayDate(selectedDate)}
            </span>
          </div>

          <Button variant="primary" size="md" onClick={() => openCreateModal()}>
            <Plus className="h-4 w-4" />
            Add Task
          </Button>
        </CardContent>
      </Card>

      {/* Daily Summary Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-[#8ba2be]">Tasks on Selected Date</p>
            <p className="mt-1 text-xl font-semibold text-white">
              {daySummary.completed} / {daySummary.total}
            </p>
            <p className="text-[11px] text-[#8ba2be]">
              {daySummary.total === 0
                ? "No tasks scheduled"
                : `${daySummary.total - daySummary.completed} remaining`}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-[#8ba2be]">Planned vs Actual Time</p>
            <p className="mt-1 text-xl font-semibold text-white">
              {formatMinutes(daySummary.actualMinutes)}{" "}
              <span className="text-sm font-normal text-[#8ba2be]">
                / {formatMinutes(daySummary.plannedMinutes)}
              </span>
            </p>
            <p className="text-[11px] text-[#8ba2be]">
              {isOfficialDate
                ? `Daily goal: ${formatMinutes(dailyStudyTargetMinutes)} · ambiguous setup activity is excluded.`
                : "Setup activity is not counted in official totals."}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-[#8ba2be]">Pending & Overdue</p>
            <p
              className={`mt-1 text-xl font-semibold ${
                overdueTasks.length > 0 ? "text-amber-300" : "text-white"
              }`}
            >
              {overdueTasks.length}
            </p>
            <p className="text-[11px] text-[#8ba2be]">
              Never auto-marked complete
            </p>
          </CardContent>
        </Card>
      </div>

      {/* 4 Study Activity Blocks */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {DEFAULT_DAILY_ALLOCATION.map((block) => {
          const slotTasks = dayTasks.filter(
            (t) => t.activity_slot === block.slot
          );
          return (
            <Card key={block.slot}>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: block.accentColor }}
                  />
                  <div className="min-w-0">
                    <CardTitle className="truncate">{block.slot}</CardTitle>
                    <CardDescription>
                      Default {block.durationMinutes} min · {slotTasks.length} task{slotTasks.length === 1 ? "" : "s"}
                    </CardDescription>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => openCreateModal(block.slot)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
              </CardHeader>
              <CardContent className="space-y-3">
                {slotTasks.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[#29466b] bg-[#0b1829]/60 px-3 py-4 text-center text-xs text-[#8ba2be]">
                    No tasks scheduled for this slot on {formatDisplayDate(selectedDate, { month: "short", day: "numeric" })}.
                  </p>
                ) : (
                  slotTasks.map((task) => (
                    <TaskCard
                      key={task.id}
                      task={task}
                      preparationStartDate={preparationStartDate}
                      subjectName={task.subject_id ? subjectsById.get(task.subject_id)?.name ?? null : null}
                      busy={busyTaskId === task.id}
                      onStatusChange={handleStatusChange}
                      onEdit={openEditModal}
                      onReschedule={openRescheduleModal}
                      onDelete={setDeletingTask}
                    />
                  ))
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Extra / Revision & Testing Tasks on Selected Date */}
      {dayTasks.some(
        (t) => !DEFAULT_DAILY_ALLOCATION.some((b) => b.slot === t.activity_slot)
      ) && (
        <Card>
          <CardHeader>
            <CardTitle>Revision & Testing / Other Tasks</CardTitle>
            <CardDescription>
              Tasks scheduled outside the 4 primary daily activity slots
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {dayTasks
              .filter(
                (t) =>
                  !DEFAULT_DAILY_ALLOCATION.some((b) => b.slot === t.activity_slot)
              )
              .map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  preparationStartDate={preparationStartDate}
                  subjectName={task.subject_id ? subjectsById.get(task.subject_id)?.name ?? null : null}
                  busy={busyTaskId === task.id}
                  onStatusChange={handleStatusChange}
                  onEdit={openEditModal}
                  onReschedule={openRescheduleModal}
                  onDelete={setDeletingTask}
                />
              ))}
          </CardContent>
        </Card>
      )}

      {isOfficialDate && (preStartDayTasks.length > 0 || unclassifiedDayTasks.length > 0) && (
        <Card className="border-amber-500/30">
          <CardHeader>
            <CardTitle>Pre-start setup history</CardTitle>
            <CardDescription>
              These records are preserved and remain editable, but are separated from the official January schedule and totals.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {preStartDayTasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                preparationStartDate={preparationStartDate}
                subjectName={task.subject_id ? subjectsById.get(task.subject_id)?.name ?? null : null}
                contextLabel={`Rescheduled before ${formatDisplayDate(preparationStartDate, { month: "short", day: "numeric" })} · excluded from official activity`}
                busy={busyTaskId === task.id}
                onStatusChange={handleStatusChange}
                onEdit={openEditModal}
                onReschedule={openRescheduleModal}
                onDelete={setDeletingTask}
              />
            ))}
            {unclassifiedDayTasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                preparationStartDate={preparationStartDate}
                subjectName={task.subject_id ? subjectsById.get(task.subject_id)?.name ?? null : null}
                contextLabel="Reschedule history unavailable · excluded from official totals"
                busy={busyTaskId === task.id}
                onStatusChange={handleStatusChange}
                onEdit={openEditModal}
                onReschedule={openRescheduleModal}
                onDelete={setDeletingTask}
              />
            ))}
          </CardContent>
        </Card>
      )}

      {/* Pending & Overdue Tasks Section */}
      {overdueTasks.length > 0 && (
        <Card className="border-amber-500/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-amber-200">
              <AlertCircle className="h-4 w-4 text-amber-400" />
              Pending & Overdue Tasks ({overdueTasks.length})
            </CardTitle>
            <CardDescription>
              Unfinished tasks from earlier dates. Original scheduled dates are permanently preserved when you reschedule.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {overdueTasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                preparationStartDate={preparationStartDate}
                isOverdue
                subjectName={task.subject_id ? subjectsById.get(task.subject_id)?.name ?? null : null}
                busy={busyTaskId === task.id}
                onStatusChange={handleStatusChange}
                onEdit={openEditModal}
                onReschedule={openRescheduleModal}
                onDelete={setDeletingTask}
              />
            ))}
          </CardContent>
        </Card>
      )}

      {/* Create / Edit Task Modal */}
      {taskModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#1c324f] bg-[#0f2036] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1c324f] px-5 py-4">
              <div>
                <h3 className="text-base font-semibold text-white">
                  {editingTask ? "Edit Task" : "Add New Task"}
                </h3>
                <p className="text-xs text-[#8ba2be]">
                  Saved securely to your Supabase account with Row Level Security.
                </p>
              </div>
              <button
                type="button"
                onClick={closeTaskModal}
                className="rounded-lg p-1.5 text-[#8ba2be] hover:bg-[#142944] hover:text-white cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTask} className="space-y-4 p-5">
              {formError && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="task-title" className="block text-xs font-medium text-slate-300">
                  Task / Topic Title *
                </label>
                <input
                  id="task-title"
                  type="text"
                  required
                  value={formState.title}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, title: e.target.value }))
                  }
                  placeholder="e.g., Introduction to arrays and lists"
                  className="h-10 w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white placeholder-[#647f9f] focus:border-teal-400 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="task-slot" className="block text-xs font-medium text-slate-300">
                    Activity Slot
                  </label>
                  <select
                    id="task-slot"
                    value={formState.activity_slot}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, activity_slot: e.target.value }))
                    }
                    className="h-10 w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white focus:border-teal-400 focus:outline-none"
                  >
                    {ACTIVITY_SLOTS.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="task-date" className="block text-xs font-medium text-slate-300">
                    Scheduled Date *
                  </label>
                  <input
                    id="task-date"
                    type="date"
                    required
                    value={formState.scheduled_date}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, scheduled_date: e.target.value }))
                    }
                    className="h-10 w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white focus:border-teal-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label htmlFor="task-planned" className="block text-xs font-medium text-slate-300">
                    Planned (min) *
                  </label>
                  <input
                    id="task-planned"
                    type="number"
                    min={1}
                    required
                    value={formState.planned_duration_minutes}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        planned_duration_minutes: Number(e.target.value),
                      }))
                    }
                    className="h-10 w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white focus:border-teal-400 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="task-actual" className="block text-xs font-medium text-slate-300">
                    Actual (min)
                  </label>
                  <input
                    id="task-actual"
                    type="number"
                    min={0}
                    value={formState.actual_duration_minutes}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        actual_duration_minutes: Number(e.target.value),
                      }))
                    }
                    className="h-10 w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white focus:border-teal-400 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="task-priority" className="block text-xs font-medium text-slate-300">
                    Priority
                  </label>
                  <select
                    id="task-priority"
                    value={formState.priority}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        priority: Number(e.target.value) as 1 | 2 | 3,
                      }))
                    }
                    className="h-10 w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white focus:border-teal-400 focus:outline-none"
                  >
                    <option value={1}>1 – High / Foundational</option>
                    <option value={2}>2 – Normal</option>
                    <option value={3}>3 – Low</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="task-status" className="block text-xs font-medium text-slate-300">
                    Status
                  </label>
                  <select
                    id="task-status"
                    value={formState.status}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        status: e.target.value as TaskStatus,
                      }))
                    }
                    className="h-10 w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white focus:border-teal-400 focus:outline-none"
                  >
                    {TASK_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="task-subject" className="block text-xs font-medium text-slate-300">
                    Subject (optional)
                  </label>
                  <select
                    id="task-subject"
                    value={formState.subject_id}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, subject_id: e.target.value }))
                    }
                    className="h-10 w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white focus:border-teal-400 focus:outline-none"
                  >
                    <option value="">None / Unassigned</option>
                    {initialSubjects.map((subject) => (
                      <option key={subject.id} value={subject.id}>
                        {subject.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="task-desc" className="block text-xs font-medium text-slate-300">
                  Description
                </label>
                <textarea
                  id="task-desc"
                  rows={2}
                  value={formState.description}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, description: e.target.value }))
                  }
                  placeholder="What specifically will you study or build?"
                  className="w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 py-2 text-sm text-white placeholder-[#647f9f] focus:border-teal-400 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="task-notes" className="block text-xs font-medium text-slate-300">
                  Notes
                </label>
                <textarea
                  id="task-notes"
                  rows={2}
                  value={formState.notes}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, notes: e.target.value }))
                  }
                  placeholder="Key takeaways, links, or doubts to revisit..."
                  className="w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 py-2 text-sm text-white placeholder-[#647f9f] focus:border-teal-400 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-[#1c324f] pt-4">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={closeTaskModal}
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={saving}>
                  {saving ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Saving...
                    </>
                  ) : editingTask ? (
                    "Save Changes"
                  ) : (
                    "Create Task"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reschedule Modal */}
      {reschedulingTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-[#1c324f] bg-[#0f2036] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1c324f] px-5 py-4">
              <h3 className="text-base font-semibold text-white">Reschedule Task</h3>
              <button
                type="button"
                onClick={() => setReschedulingTask(null)}
                className="rounded-lg p-1.5 text-[#8ba2be] hover:bg-[#142944] hover:text-white cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmReschedule} className="space-y-4 p-5">
              {rescheduleError && (
                <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                  {rescheduleError}
                </div>
              )}
              <div className="rounded-lg border border-[#1c324f] bg-[#0b1829] p-3 text-xs space-y-1">
                <p className="font-semibold text-white">{reschedulingTask.title}</p>
                <p className="text-[#8ba2be]">
                  Original date:{" "}
                  <span className="font-mono text-slate-200">
                    {formatDisplayDate(reschedulingTask.original_scheduled_date)}
                  </span>
                </p>
                <p className="text-[#8ba2be]">
                  Currently scheduled:{" "}
                  <span className="font-mono text-slate-200">
                    {formatDisplayDate(reschedulingTask.scheduled_date)}
                  </span>
                </p>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="new-date" className="block text-xs font-medium text-slate-300">
                  New Scheduled Date *
                </label>
                <input
                  id="new-date"
                  type="date"
                  required
                  value={newScheduleDate}
                  onChange={(e) => setNewScheduleDate(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white focus:border-teal-400 focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="reason" className="block text-xs font-medium text-slate-300">
                  Reason (optional)
                </label>
                <textarea
                  id="reason"
                  rows={2}
                  value={rescheduleReason}
                  onChange={(e) => setRescheduleReason(e.target.value)}
                  placeholder="e.g., College exam preparation, needs more practice..."
                  className="w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 py-2 text-sm text-white placeholder-[#647f9f] focus:border-teal-400 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setReschedulingTask(null)}
                  disabled={rescheduling}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={rescheduling}>
                  {rescheduling ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Rescheduling...
                    </>
                  ) : (
                    "Save New Date"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl border border-[#1c324f] bg-[#0f2036] p-5 shadow-2xl">
            <h3 className="text-base font-semibold text-white">Delete task?</h3>
            <p className="mt-2 text-xs leading-relaxed text-[#8ba2be]">
              Are you sure you want to permanently delete{" "}
              <strong className="text-slate-100">&quot;{deletingTask.title}&quot;</strong>?
              This action cannot be undone.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setDeletingTask(null)}
                disabled={deleting}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={handleConfirmDelete}
                disabled={deleting}
              >
                {deleting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  "Delete Task"
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TaskCard({
  task,
  subjectName,
  preparationStartDate,
  contextLabel,
  isOverdue = false,
  busy,
  onStatusChange,
  onEdit,
  onReschedule,
  onDelete,
}: {
  task: Task;
  subjectName: string | null;
  preparationStartDate: string;
  contextLabel?: string;
  isOverdue?: boolean;
  busy: boolean;
  onStatusChange: (task: Task, status: TaskStatus) => void;
  onEdit: (task: Task) => void;
  onReschedule: (task: Task) => void;
  onDelete: (task: Task) => void;
}) {
  const isCompleted = task.status === "Completed";
  const completedBeforeOfficialStart = isCompleted && (
    task.completed_at === null ||
    Date.parse(task.completed_at) < Date.parse(`${preparationStartDate}T00:00:00+05:30`)
  );
  const wasRescheduled = task.original_scheduled_date !== task.scheduled_date;

  return (
    <div className="rounded-xl border border-[#1c324f] bg-[#0b1829] p-3.5 transition-colors hover:border-[#29466b]">
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={isCompleted}
          disabled={busy}
          onChange={(e) =>
            onStatusChange(
              task,
              e.target.checked ? "Completed" : "In Progress"
            )
          }
          aria-label={`Mark ${task.title} as completed`}
          className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-teal-500"
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <p
              className={`text-sm font-medium ${
                isCompleted ? "text-[#8ba2be] line-through" : "text-white"
              }`}
            >
              {task.title}
            </p>
            <Badge variant={STATUS_BADGE_VARIANT[task.status]}>
              {completedBeforeOfficialStart ? "Completed during setup" : task.status}
            </Badge>
            {contextLabel && <Badge variant="amber">{contextLabel}</Badge>}
            {task.priority === 1 && (
              <Badge variant={PRIORITY_LABELS[1].variant}>Foundational</Badge>
            )}
            {subjectName && <Badge variant="default">{subjectName}</Badge>}
          </div>

          {task.description && (
            <p className="text-xs text-[#8ba2be]">{task.description}</p>
          )}

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#8ba2be]">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3 text-teal-400" />
              {formatMinutes(task.actual_duration_minutes)} /{" "}
              {formatMinutes(task.planned_duration_minutes)}
            </span>
            {(isOverdue || wasRescheduled) && (
              <span className="inline-flex items-center gap-1 text-amber-300">
                <Calendar className="h-3 w-3" />
                Original: {formatDisplayDate(task.original_scheduled_date, { month: "short", day: "numeric" })}
              </span>
            )}
            {wasRescheduled && (
              <span className="text-slate-400">
                Rescheduled {task.reschedule_count}×
              </span>
            )}
          </div>

          {task.notes && (
            <p className="rounded-md bg-[#0f2036] px-2.5 py-1.5 text-[11px] text-slate-300">
              {task.notes}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <select
              value={task.status}
              disabled={busy}
              onChange={(e) =>
                onStatusChange(task, e.target.value as TaskStatus)
              }
              aria-label={`Change status for ${task.title}`}
              className="h-7 rounded-md border border-[#29466b] bg-[#0f2036] px-2 text-[11px] text-slate-200 focus:border-teal-400 focus:outline-none"
            >
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11px]"
              onClick={() => onReschedule(task)}
              disabled={busy}
            >
              <CalendarArrowUp className="h-3 w-3" />
              Reschedule
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11px]"
              onClick={() => onEdit(task)}
              disabled={busy}
            >
              <Edit3 className="h-3 w-3" />
              Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11px] text-rose-300 hover:bg-rose-500/10 hover:text-rose-200"
              onClick={() => onDelete(task)}
              disabled={busy}
            >
              <Trash2 className="h-3 w-3" />
              Delete
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
