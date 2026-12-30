"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  Clock3,
  ClipboardCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PREPARATION_TIME_ZONE } from "@/lib/constants/defaults";
import { formatDisplayDate, formatMinutes, getTodayString } from "@/lib/utils/dates";
import type { AnalyticsAssessment, AnalyticsData } from "@/lib/analytics/data";
import { useRouter } from "next/navigation";

interface AnalyticsDashboardProps {
  isConfigured: boolean;
  userId: string | null;
  data: AnalyticsData;
  preparationStartDate: string;
  aiLoadError: string | null;
  initialError: string | null;
}

type Range = "7" | "30" | "90" | "all" | "custom";
type TimedRecord = { date: string; minutes: number; subjectId: string | null };

const colors = ["#2dd4bf", "#38bdf8", "#a78bfa", "#fbbf24", "#fb7185", "#34d399", "#818cf8"];
const tooltipStyle = {
  backgroundColor: "#0b1829",
  border: "1px solid #29466b",
  borderRadius: 10,
  color: "#e2e8f0",
  fontSize: 12,
};

function subtractDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day - days));
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
}

function mondayOf(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));
  const delta = (value.getUTCDay() + 6) % 7;
  value.setUTCDate(value.getUTCDate() - delta);
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
}

function monthOf(date: string) {
  return date.slice(0, 7);
}

function shortLabel(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [, month, day] = value.split("-");
    return `${month}/${day}`;
  }
  if (/^\d{4}-\d{2}$/.test(value)) {
    const [year, month] = value.split("-");
    return new Date(Number(year), Number(month) - 1, 1).toLocaleDateString("en", { month: "short", year: "2-digit" });
  }
  return value;
}

function withinRange(date: string, start: string, end: string, range: Range, preparationStartDate: string) {
  return date >= preparationStartDate && (range === "all" || (date >= start && date <= end));
}

function periodKey(date: string, range: Range, start: string, end: string) {
  if (range === "all") {
    const span = Math.max(0, Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000));
    return span > 365 ? monthOf(date) : mondayOf(date);
  }
  if (range === "90") return mondayOf(date);
  return date;
}

function aggregateByPeriod<T>(
  rows: T[],
  getDate: (row: T) => string,
  getValue: (row: T) => number,
  range: Range,
  start: string,
  end: string,
  preparationStartDate: string
) {
  const values = new Map<string, number>();
  for (const row of rows) {
    const date = getDate(row);
    if (!date || !withinRange(date, start, end, range, preparationStartDate)) continue;
    const key = periodKey(date, range, start, end);
    values.set(key, (values.get(key) ?? 0) + getValue(row));
  }
  return [...values.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, value]) => ({ date: shortLabel(date), value }));
}

function getDateSpan(range: Range, today: string, customStart: string, customEnd: string) {
  if (range === "7") return { start: subtractDays(today, 6), end: today };
  if (range === "30") return { start: subtractDays(today, 29), end: today };
  if (range === "90") return { start: subtractDays(today, 89), end: today };
  if (range === "custom") return { start: customStart, end: customEnd };
  return { start: "0001-01-01", end: "9999-12-31" };
}

export function AnalyticsDashboard({
  isConfigured,
  userId,
  data: initialData,
  preparationStartDate,
  aiLoadError,
  initialError,
}: AnalyticsDashboardProps) {
  const router = useRouter();
  const today = getTodayString();
  const [range, setRange] = useState<Range>("30");
  const [customStart, setCustomStart] = useState(subtractDays(today, 29));
  const [customEnd, setCustomEnd] = useState(today);
  const [subjectFilter, setSubjectFilter] = useState("all");
  const requestedSpan = getDateSpan(range, today, customStart, customEnd);
  const start = requestedSpan.start < preparationStartDate
    ? preparationStartDate
    : requestedSpan.start;
  const end = requestedSpan.end > today ? today : requestedSpan.end;
  const rangeValid = range !== "custom" || (Boolean(start) && Boolean(end) && start <= end);
  const [data, setData] = useState(initialData);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [rangeAIError, setRangeAIError] = useState(aiLoadError);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [retryHistory, setRetryHistory] = useState(0);
  const historyCache = useRef(new Map<string, { data: AnalyticsData; aiLoadError: string | null }>());
  const initialStart = subtractDays(today, 89) < preparationStartDate
    ? preparationStartDate
    : subtractDays(today, 89);
  const requiresHistoryFetch = range === "all" ||
    (range === "custom" && (start < initialStart || end > today));

  useEffect(() => {
    historyCache.current.clear();
  }, [initialData]);

  useEffect(() => {
    if (!requiresHistoryFetch || !rangeValid || !userId) {
      setData(initialData);
      setRangeError(null);
      setRangeAIError(aiLoadError);
      setIsLoadingHistory(false);
      return;
    }

    const cacheKey = `${userId}:${preparationStartDate}:${range === "all" ? "all" : `${start}:${end}`}`;
    const cached = historyCache.current.get(cacheKey);
    if (cached) {
      setData(cached.data);
      setRangeError(null);
      setRangeAIError(cached.aiLoadError);
      setIsLoadingHistory(false);
      return;
    }

    const controller = new AbortController();
    const params = range === "all"
      ? new URLSearchParams({ all: "true" })
      : new URLSearchParams({ start, end });
    setIsLoadingHistory(true);
    setRangeError(null);
    void fetch(`/api/analytics?${params.toString()}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json() as {
          data?: AnalyticsData;
          aiLoadError?: string | null;
          error?: string;
        };
        if (!response.ok) throw new Error(payload.error || "Could not load the selected analytics range.");
        if (!payload.data || !Array.isArray(payload.data.tasks)) {
          throw new Error("The analytics response was incomplete. Please retry.");
        }
        const loaded = { data: payload.data, aiLoadError: payload.aiLoadError ?? null };
        historyCache.current.set(cacheKey, loaded);
        setData(loaded.data);
        setRangeAIError(loaded.aiLoadError);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setRangeError(error instanceof Error ? error.message : "Could not load the selected analytics range.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingHistory(false);
      });

    return () => controller.abort();
  }, [aiLoadError, end, initialData, preparationStartDate, range, rangeValid, requiresHistoryFetch, retryHistory, start, userId]);

  const { tasks, sessions, tests, revisions, topics, subjects, hasStudySessions, aiAssessments, aiQuestionStats } = data;
  const subjectNames = useMemo(() => new Map(subjects.map((subject) => [subject.id, subject.name])), [subjects]);

  const taskRows = useMemo(
    () => tasks.filter((task) =>
      withinRange(task.scheduled_date, start, end, range, preparationStartDate) &&
      (subjectFilter === "all" || task.subject_id === subjectFilter)
    ),
    [tasks, start, end, range, subjectFilter, preparationStartDate]
  );
  const filteredSessions = useMemo(
    () => sessions.filter((session) =>
      withinRange(session.session_date, start, end, range, preparationStartDate) &&
      (subjectFilter === "all" || session.subject_id === subjectFilter)
    ),
    [sessions, start, end, range, subjectFilter, preparationStartDate]
  );
  const taskStudyRows = useMemo(
    () => taskRows.filter((task) =>
      task.actual_duration_minutes > 0 &&
      task.status === "Completed" &&
      task.completed_at !== null &&
      Date.parse(task.completed_at) >= Date.parse(`${preparationStartDate}T00:00:00+05:30`)
    )
      .map((task) => ({ date: task.scheduled_date, minutes: task.actual_duration_minutes, subject_id: task.subject_id })),
    [taskRows, preparationStartDate]
  );
  const actualStudyRows: TimedRecord[] = hasStudySessions
    ? filteredSessions.map((session) => ({ date: session.session_date, minutes: session.duration_minutes, subjectId: session.subject_id }))
    : taskStudyRows.map((task) => ({ date: task.date, minutes: task.minutes, subjectId: task.subject_id }));
  const scopedStudyRows = subjectFilter === "all"
    ? actualStudyRows
    : actualStudyRows.filter((session) => session.subjectId === subjectFilter);
  const totalTasks = taskRows.length;
  const isOfficialTaskCompletion = (task: (typeof taskRows)[number]) =>
    task.status === "Completed" &&
    task.completed_at !== null &&
    Date.parse(task.completed_at) >= Date.parse(`${preparationStartDate}T00:00:00+05:30`);
  const completedTasks = taskRows.filter(isOfficialTaskCompletion).length;
  const pendingTasks = totalTasks - completedTasks;
  const overdueTasks = taskRows.filter((task) => !isOfficialTaskCompletion(task) && task.scheduled_date < today).length;
  const totalStudyMinutes = scopedStudyRows.reduce((total, record) => total + record.minutes, 0);
  const filteredTests = tests.filter((test) =>
    withinRange(test.test_date, start, end, range, preparationStartDate) &&
    (subjectFilter === "all" || test.subject_id === subjectFilter)
  );
  const completedAI = aiAssessments.filter((assessment) =>
    assessment.status === "completed" &&
    assessment.assessment_date <= today &&
    withinRange(assessment.assessment_date, start, end, range, preparationStartDate)
  );
  const completedAIIds = new Set(completedAI.map((assessment) => assessment.id));
  const filteredAIQuestionStats = aiQuestionStats.filter((stat) =>
    completedAIIds.has(stat.assessment_id) &&
    (subjectFilter === "all" || stat.subject_id === subjectFilter)
  );
  const aiScoreByAssessment = new Map<string, { correct: number; total: number }>();
  for (const stat of filteredAIQuestionStats) {
    const current = aiScoreByAssessment.get(stat.assessment_id) ?? { correct: 0, total: 0 };
    current.total += 1;
    if (stat.is_correct) current.correct += 1;
    aiScoreByAssessment.set(stat.assessment_id, current);
  }
  const filteredAI = subjectFilter === "all"
    ? completedAI
    : completedAI.filter((assessment) => aiScoreByAssessment.has(assessment.id));
  const aiPercentage = (assessment: AnalyticsAssessment) => {
    if (subjectFilter === "all") return Number(assessment.percentage ?? 0);
    const score = aiScoreByAssessment.get(assessment.id);
    return score && score.total ? score.correct / score.total * 100 : 0;
  };
  const aiAverage = filteredAI.length
    ? filteredAI.reduce((sum, assessment) => sum + aiPercentage(assessment), 0) / filteredAI.length
    : 0;
  const aiBest = filteredAI.length
    ? Math.max(...filteredAI.map(aiPercentage))
    : 0;
  const aiTrendMap = new Map<string, { total: number; count: number }>();
  for (const assessment of filteredAI) {
    const key = periodKey(assessment.assessment_date, range, start, end);
    const current = aiTrendMap.get(key) ?? { total: 0, count: 0 };
    current.total += aiPercentage(assessment);
    current.count += 1;
    aiTrendMap.set(key, current);
  }
  const aiTrend = [...aiTrendMap.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, value]) => ({ date: shortLabel(date), value: value.total / value.count }));
  const aiSubjectMap = new Map<string, { correct: number; total: number }>();
  const aiTopicMap = new Map<string, { correct: number; total: number }>();
  for (const stat of filteredAIQuestionStats) {
    const subjectKey = stat.subject_id ?? "unassigned";
    const subjectValue = aiSubjectMap.get(subjectKey) ?? { correct: 0, total: 0 };
    subjectValue.total += 1;
    if (stat.is_correct) subjectValue.correct += 1;
    aiSubjectMap.set(subjectKey, subjectValue);
    const topicKey = stat.topic_id ?? "unassigned";
    const topicValue = aiTopicMap.get(topicKey) ?? { correct: 0, total: 0 };
    topicValue.total += 1;
    if (stat.is_correct) topicValue.correct += 1;
    aiTopicMap.set(topicKey, topicValue);
  }
  const aiSubjectPerformance = [...aiSubjectMap.entries()]
    .map(([id, value]) => ({
      subject: id === "unassigned" ? "Unassigned" : subjectNames.get(id) ?? "Other",
      percentage: value.total ? (value.correct / value.total) * 100 : 0,
    }))
    .sort((left, right) => left.subject.localeCompare(right.subject));
  const aiWeakTopics = [...aiTopicMap.entries()]
    .filter(([id]) => id !== "unassigned")
    .map(([id, value]) => ({
      topic: topics.find((item) => item.id === id)?.name ?? "Topic",
      percentage: value.total ? (value.correct / value.total) * 100 : 0,
      count: value.total,
    }))
    .filter((item) => item.percentage < 70)
    .sort((left, right) => left.percentage - right.percentage)
    .slice(0, 8);
  const testAverage = filteredTests.length
    ? filteredTests.reduce((total, test) => total + test.percentage, 0) / filteredTests.length
    : null;
  const filteredTopics = topics.filter((topic) =>
    subjectFilter === "all" || topic.subject_id === subjectFilter
  );
  const officialTopicStatus = (topic: (typeof filteredTopics)[number]) => {
    if (topic.status === "Completed") {
      return topic.date_completed &&
        withinRange(topic.date_completed, start, end, range, preparationStartDate)
        ? topic.status
        : "Not Started";
    }
    if (topic.status === "In Progress") {
      const lastUpdated = Date.parse(topic.updated_at);
      const startedDuringOfficialPeriod = topic.date_started
        ? topic.date_started >= preparationStartDate
        : Number.isFinite(lastUpdated) && lastUpdated >= Date.parse(`${preparationStartDate}T00:00:00+05:30`);
      return Number.isFinite(lastUpdated) &&
        lastUpdated >= Date.parse(`${preparationStartDate}T00:00:00+05:30`) &&
        startedDuringOfficialPeriod &&
        withinRange(topic.updated_at.slice(0, 10), start, end, range, preparationStartDate)
        ? topic.status
        : "Not Started";
    }
    return topic.status;
  };
  const completedTopics = filteredTopics.filter((topic) => officialTopicStatus(topic) === "Completed").length;
  const inProgressTopics = filteredTopics.filter((topic) => officialTopicStatus(topic) === "In Progress").length;
  const notStartedTopics = filteredTopics.filter((topic) => officialTopicStatus(topic) === "Not Started").length;
  const otherTopics = filteredTopics.length - completedTopics - inProgressTopics - notStartedTopics;
  const filteredRevisions = revisions.filter((revision) => {
    const effectiveDate = revision.status === "Completed" && revision.completed_date
      ? revision.completed_date
      : revision.scheduled_date;
    return withinRange(effectiveDate, start, end, range, preparationStartDate) &&
      (subjectFilter === "all" || revision.subject_id === subjectFilter);
  });
  const completedRevisions = filteredRevisions.filter((revision) => revision.status === "Completed").length;
  const pendingRevisions = filteredRevisions.filter((revision) =>
    revision.status === "Scheduled" || revision.status === "Needs Another Review"
  );
  const overdueRevisions = pendingRevisions.filter((revision) => revision.scheduled_date < today).length;
  const learningProgress = filteredTopics.length
    ? Math.round((completedTopics / filteredTopics.length) * 100)
    : 0;

  const studyTrend = aggregateByPeriod(scopedStudyRows, (row) => row.date, (row) => row.minutes, range, start, end, preparationStartDate);
  const taskTrendMap = new Map<string, { date: string; completed: number; pending: number }>();
  for (const task of taskRows) {
    const key = periodKey(task.scheduled_date, range, start, end);
    const current = taskTrendMap.get(key) ?? { date: shortLabel(key), completed: 0, pending: 0 };
    if (isOfficialTaskCompletion(task)) current.completed += 1;
    else current.pending += 1;
    taskTrendMap.set(key, current);
  }
  const taskTrend = [...taskTrendMap.values()];
  const subjectTaskMap = new Map<string, { subject: string; completed: number; pending: number }>();
  for (const task of taskRows) {
    const key = task.subject_id ?? "unassigned";
    const current = subjectTaskMap.get(key) ?? { subject: task.subject_id ? subjectNames.get(task.subject_id) ?? "Other" : "Unassigned", completed: 0, pending: 0 };
    if (isOfficialTaskCompletion(task)) current.completed += 1;
    else current.pending += 1;
    subjectTaskMap.set(key, current);
  }
  const subjectTasks = [...subjectTaskMap.values()].sort((left, right) => left.subject.localeCompare(right.subject));

  const subjectStudyMap = new Map<string, number>();
  for (const record of scopedStudyRows) {
    const key = record.subjectId ?? "unassigned";
    subjectStudyMap.set(key, (subjectStudyMap.get(key) ?? 0) + record.minutes);
  }
  const subjectStudy = [...subjectStudyMap.entries()]
    .map(([id, minutes]) => ({ subject: id === "unassigned" ? "Unassigned" : subjectNames.get(id) ?? "Other", minutes }))
    .sort((left, right) => right.minutes - left.minutes);

  const topicSubjectMap = new Map<string, { subject: string; completed: number; inProgress: number; notStarted: number; other: number }>();
  for (const topic of filteredTopics) {
    const key = topic.subject_id ?? "unassigned";
    const current = topicSubjectMap.get(key) ?? {
      subject: topic.subject_id ? subjectNames.get(topic.subject_id) ?? "Other" : "Unassigned",
      completed: 0, inProgress: 0, notStarted: 0, other: 0,
    };
    const status = officialTopicStatus(topic);
    if (status === "Completed") current.completed += 1;
    else if (status === "In Progress") current.inProgress += 1;
    else if (status === "Not Started") current.notStarted += 1;
    else current.other += 1;
    topicSubjectMap.set(key, current);
  }
  const topicBySubject = [...topicSubjectMap.values()].sort((left, right) => left.subject.localeCompare(right.subject));
  const testTrendMap = new Map<string, { total: number; count: number }>();
  for (const test of filteredTests) {
    const key = periodKey(test.test_date, range, start, end);
    const current = testTrendMap.get(key) ?? { total: 0, count: 0 };
    current.total += test.percentage;
    current.count += 1;
    testTrendMap.set(key, current);
  }
  const testTrend = [...testTrendMap.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, result]) => ({ date: shortLabel(date), value: result.total / result.count }));
  const testHistory = [...filteredTests].sort((left, right) => right.test_date.localeCompare(left.test_date)).slice(0, 10);
  const revisionTrendMap = new Map<string, { date: string; completed: number; pending: number }>();
  for (const revision of filteredRevisions) {
    const effectiveDate = revision.status === "Completed" && revision.completed_date
      ? revision.completed_date
      : revision.scheduled_date;
    const key = periodKey(effectiveDate, range, start, end);
    const current = revisionTrendMap.get(key) ?? { date: shortLabel(key), completed: 0, pending: 0 };
    if (revision.status === "Completed") current.completed += 1;
    else if (revision.status === "Scheduled" || revision.status === "Needs Another Review") current.pending += 1;
    revisionTrendMap.set(key, current);
  }
  const revisionTrend = [...revisionTrendMap.values()];
  const topicStatusData = [
    { name: "Completed", value: completedTopics },
    { name: "In progress", value: inProgressTopics },
    { name: "Not started", value: notStartedTopics },
    { name: "Other", value: otherTopics },
  ].filter((item) => item.value > 0);
  const studyDays = new Set(scopedStudyRows.map((record) => record.date)).size;
  const earliestDataDate = [
    ...tasks.map((task) => task.scheduled_date),
    ...sessions.map((session) => session.session_date),
    ...tests.map((test) => test.test_date),
    ...revisions.map((revision) => revision.scheduled_date),
    ...topics.map((topic) => topic.created_at.slice(0, 10)),
  ].filter((date) => date >= preparationStartDate && date <= today).sort()[0];
  const selectedDays = range === "custom"
    ? Math.max(1, Math.floor((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1)
    : range === "all"
      ? earliestDataDate
        ? Math.max(1, Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${earliestDataDate}T00:00:00Z`)) / 86400000) + 1)
        : 1
      : Number(range);
  const dailyAverageMinutes = totalStudyMinutes / selectedDays;
  const weekStart = mondayOf(today);
  const monthStart = `${today.slice(0, 7)}-01`;
  const studyToday = scopedStudyRows.filter((record) => record.date === today).reduce((sum, row) => sum + row.minutes, 0);
  const studyThisWeek = scopedStudyRows.filter((record) => record.date >= weekStart && record.date <= today).reduce((sum, row) => sum + row.minutes, 0);
  const studyThisMonth = scopedStudyRows.filter((record) => record.date >= monthStart && record.date <= today).reduce((sum, row) => sum + row.minutes, 0);
  const boundedStudyToday = withinRange(today, start, end, range, preparationStartDate) ? studyToday : 0;
  const boundedStudyWeek = withinRange(today, start, end, range, preparationStartDate) ? studyThisWeek : 0;
  const boundedStudyMonth = withinRange(today, start, end, range, preparationStartDate) ? studyThisMonth : 0;

  if (!isConfigured) {
    return <EmptyState icon={<BarChart3 className="h-5 w-5" />} title="Supabase setup required" description="Connect Supabase to calculate analytics from your real study and preparation records." action={<Link className="text-sm text-teal-300 underline" href="/settings#supabase-setup">Open setup guide</Link>} />;
  }
  if (!userId) {
    return <EmptyState icon={<AlertCircle className="h-5 w-5 text-amber-400" />} title="Sign in to view analytics" description="Analytics are calculated from records belonging to your authenticated account." action={<Link className="text-sm text-teal-300 underline" href="/login?redirectedFrom=/analytics">Sign in</Link>} />;
  }
  if (initialError) {
    return <div role="alert" className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-sm text-rose-200"><p>{initialError}</p><p className="mt-2 text-xs">Statistics are hidden because the source records could not be loaded.</p><Button variant="outline" size="sm" className="mt-3" onClick={() => router.refresh()}>Retry loading analytics</Button></div>;
  }
  if (isLoadingHistory) {
    return (
      <div role="status" aria-live="polite" className="space-y-4">
        <p className="text-sm text-teal-200">Loading the selected analytics history...</p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, index) => <div key={index} className="h-24 animate-pulse rounded-xl border border-[#1c324f] bg-[#102139]" />)}
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          {Array.from({ length: 4 }, (_, index) => <div key={index} className="h-80 animate-pulse rounded-xl border border-[#1c324f] bg-[#102139]" />)}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setRange("30")}>Return to last 30 days</Button>
      </div>
    );
  }
  if (rangeError) {
    return (
      <div role="alert" className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-sm text-rose-200">
        <p>{rangeError}</p>
        <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setRetryHistory((count) => count + 1)}>Retry loading this range</Button>
        <Button type="button" variant="ghost" size="sm" className="ml-2 mt-3" onClick={() => setRange("30")}>Return to last 30 days</Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2">
            {(["7", "30", "90", "all", "custom"] as Range[]).map((item) => (
              <button key={item} type="button" onClick={() => setRange(item)} className={`rounded-lg border px-3 py-2 text-xs font-medium ${range === item ? "border-teal-400/50 bg-teal-500/15 text-teal-200" : "border-[#29466b] text-slate-300 hover:bg-[#142944]"}`}>
                {item === "all" ? "All time" : item === "custom" ? "Custom" : `Last ${item} days`}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {range === "custom" && (
              <>
                <label className="text-xs text-[#8ba2be]">From <input type="date" min={preparationStartDate} max={today} value={customStart} onChange={(event) => setCustomStart(event.target.value)} className={dateInputClass} /></label>
                <label className="text-xs text-[#8ba2be]">To <input type="date" min={preparationStartDate} max={today} value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} className={dateInputClass} /></label>
              </>
            )}
            <label className="text-xs text-[#8ba2be]">Subject
              <select value={subjectFilter} onChange={(event) => setSubjectFilter(event.target.value)} className={`${selectClass} ml-2`}>
                <option value="all">All subjects</option>
                {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
              </select>
            </label>
          </div>
        </CardContent>
      </Card>
      {!rangeValid && <p role="alert" className="text-xs text-rose-300">The custom start date must be on or before the end date.</p>}
      {data.rescheduleHistoryWarning && (
        <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
          {data.rescheduleHistoryWarning}
        </p>
      )}
      <p className="text-[11px] text-[#647f9f]">
        Official preparation statistics begin {formatDisplayDate(preparationStartDate, { month: "long", day: "numeric", year: "numeric" })} ({PREPARATION_TIME_ZONE}). Earlier setup/testing activity is excluded.
      </p>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard icon={<CalendarCheck />} label="Total tasks" value={totalTasks.toLocaleString()} />
        <MetricCard icon={<CheckCircle2 />} label="Completed tasks" value={completedTasks.toLocaleString()} detail={`${totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0}% completion`} />
        <MetricCard icon={<Clock3 />} label="Pending tasks" value={pendingTasks.toLocaleString()} detail={`${overdueTasks} overdue`} />
        <MetricCard icon={<BarChart3 />} label="Task completion" value={`${totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0}%`} />
        <MetricCard icon={<Clock3 />} label="Actual study time" value={formatMinutes(totalStudyMinutes)} detail={`${Math.round(dailyAverageMinutes)}m per calendar day in range`} />
        <MetricCard icon={<BookOpen />} label="Completed topics" value={completedTopics.toLocaleString()} detail={`${learningProgress}% of ${filteredTopics.length.toLocaleString()} topics in range`} />
        <MetricCard icon={<ClipboardCheck />} label="Tests taken" value={filteredTests.length.toLocaleString()} detail={filteredTests.length ? `Best ${Math.max(...filteredTests.map((test) => test.percentage)).toFixed(1)}%` : "No test records in range"} />
        <MetricCard icon={<BarChart3 />} label="Average test percentage" value={testAverage === null ? "—" : `${testAverage.toFixed(1)}%`} />
      </div>

      {rangeAIError ? (
        <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">{rangeAIError}</p>
      ) : <div className="grid gap-3 sm:grid-cols-3">
        <MetricCard icon={<ClipboardCheck />} label="AI assessments" value={filteredAI.length.toLocaleString()} detail="Completed, actual submissions only" />
        <MetricCard icon={<BarChart3 />} label="Average AI assessment score" value={`${aiAverage.toFixed(1)}%`} detail={filteredAI.length === 0 ? "No completed AI assessments in range" : `Best ${aiBest.toFixed(1)}%`} />
        <MetricCard icon={<BookOpen />} label="Weak AI topics" value={aiWeakTopics.length.toLocaleString()} detail="Under 70% answer accuracy in selected range" />
      </div>}

      <Card>
        <CardHeader><CardTitle>Study time snapshot</CardTitle><CardDescription>Actual recorded time only. Study sessions are used when present; task actual minutes are used only if no sessions are recorded.</CardDescription></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          <MetricCard label="Today" value={formatMinutes(boundedStudyToday)} />
          <MetricCard label="This week" value={formatMinutes(boundedStudyWeek)} />
          <MetricCard label="This month" value={formatMinutes(boundedStudyMonth)} />
        </CardContent>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <ChartCard title="Study activity trend" description={`${studyDays} distinct study day${studyDays === 1 ? "" : "s"} recorded in the selected range`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={studyTrend}><CartesianGrid stroke="#1c324f" strokeDasharray="3 3" /><XAxis dataKey="date" tick={{ fill: "#8ba2be", fontSize: 10 }} /><YAxis tick={{ fill: "#8ba2be", fontSize: 10 }} /><Tooltip contentStyle={tooltipStyle} formatter={(value) => [`${value} min`, "Study time"]} /><Line type="monotone" dataKey="value" name="Minutes" stroke="#2dd4bf" strokeWidth={2} dot={false} /></LineChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Study time by subject" description="Actual minutes grouped by the subject attached to each session or task">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={subjectStudy} layout="vertical"><CartesianGrid stroke="#1c324f" strokeDasharray="3 3" /><XAxis type="number" tick={{ fill: "#8ba2be", fontSize: 10 }} /><YAxis type="category" dataKey="subject" width={110} tick={{ fill: "#8ba2be", fontSize: 10 }} /><Tooltip contentStyle={tooltipStyle} formatter={(value) => [`${value} min`, "Study time"]} /><Bar dataKey="minutes" fill="#2dd4bf" radius={[0, 5, 5, 0]} /></BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Completed vs pending tasks" description="Tasks grouped by scheduled date">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={taskTrend}><CartesianGrid stroke="#1c324f" strokeDasharray="3 3" /><XAxis dataKey="date" tick={{ fill: "#8ba2be", fontSize: 10 }} /><YAxis allowDecimals={false} tick={{ fill: "#8ba2be", fontSize: 10 }} /><Tooltip contentStyle={tooltipStyle} /><Legend /><Bar dataKey="completed" name="Completed" stackId="tasks" fill="#2dd4bf" /><Bar dataKey="pending" name="Pending" stackId="tasks" fill="#fbbf24" /></BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Task completion by subject" description="Counts in the selected date range">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={subjectTasks}><CartesianGrid stroke="#1c324f" strokeDasharray="3 3" /><XAxis dataKey="subject" tick={{ fill: "#8ba2be", fontSize: 10 }} interval={0} angle={-15} textAnchor="end" height={55} /><YAxis allowDecimals={false} tick={{ fill: "#8ba2be", fontSize: 10 }} /><Tooltip contentStyle={tooltipStyle} /><Legend /><Bar dataKey="completed" name="Completed" fill="#2dd4bf" /><Bar dataKey="pending" name="Pending" fill="#fbbf24" /></BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Learning topic status" description="Existing topics, with progress counted only when its completion or update date is in the official range">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart><Pie data={topicStatusData} dataKey="value" nameKey="name" innerRadius={55} outerRadius={95} paddingAngle={3} label={({ name, value }) => `${name}: ${value}`}>{topicStatusData.map((entry, index) => <Cell key={entry.name} fill={colors[index % colors.length]} />)}</Pie><Tooltip contentStyle={tooltipStyle} /><Legend /></PieChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Subject-wise learning progress" description="Preserved learning content with pre-start status activity excluded">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={topicBySubject}><CartesianGrid stroke="#1c324f" strokeDasharray="3 3" /><XAxis dataKey="subject" tick={{ fill: "#8ba2be", fontSize: 10 }} interval={0} angle={-15} textAnchor="end" height={55} /><YAxis allowDecimals={false} tick={{ fill: "#8ba2be", fontSize: 10 }} /><Tooltip contentStyle={tooltipStyle} /><Legend /><Bar dataKey="completed" name="Completed" stackId="topics" fill="#2dd4bf" /><Bar dataKey="inProgress" name="In progress" stackId="topics" fill="#38bdf8" /><Bar dataKey="notStarted" name="Not started" stackId="topics" fill="#64748b" /><Bar dataKey="other" name="Other status" stackId="topics" fill="#a78bfa" /></BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Test performance trend" description="Recorded percentages; a period value is the average of its test results">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={testTrend}><CartesianGrid stroke="#1c324f" strokeDasharray="3 3" /><XAxis dataKey="date" tick={{ fill: "#8ba2be", fontSize: 10 }} /><YAxis domain={[0, 100]} tick={{ fill: "#8ba2be", fontSize: 10 }} /><Tooltip contentStyle={tooltipStyle} formatter={(value) => [`${Number(value).toFixed(1)}%`, "Average score"]} /><Line type="monotone" dataKey="value" stroke="#a78bfa" strokeWidth={2} dot={{ r: 3 }} /></LineChart>
          </ResponsiveContainer>
        </ChartCard>
        {!rangeAIError && <>
        <ChartCard title="AI assessment score trend" description="Average percentage from completed AI assessments, grouped by the selected time range">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={aiTrend}><CartesianGrid stroke="#1c324f" strokeDasharray="3 3" /><XAxis dataKey="date" tick={{ fill: "#8ba2be", fontSize: 10 }} /><YAxis domain={[0, 100]} tick={{ fill: "#8ba2be", fontSize: 10 }} /><Tooltip contentStyle={tooltipStyle} formatter={(value) => [`${Number(value).toFixed(1)}%`, "Average score"]} /><Line type="monotone" dataKey="value" stroke="#2dd4bf" strokeWidth={2} dot={{ r: 3 }} /></LineChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="AI assessment performance by subject" description="Accuracy based on saved answers to completed assessments">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={aiSubjectPerformance}><CartesianGrid stroke="#1c324f" strokeDasharray="3 3" /><XAxis dataKey="subject" tick={{ fill: "#8ba2be", fontSize: 10 }} interval={0} angle={-15} textAnchor="end" height={55} /><YAxis domain={[0, 100]} tick={{ fill: "#8ba2be", fontSize: 10 }} /><Tooltip contentStyle={tooltipStyle} formatter={(value) => [`${Number(value).toFixed(1)}%`, "Answer accuracy"]} /><Bar dataKey="percentage" fill="#38bdf8" radius={[5, 5, 0, 0]} /></BarChart>
          </ResponsiveContainer>
        </ChartCard>
        </>}
        <ChartCard title="Revision progress" description={`${overdueRevisions} overdue revision${overdueRevisions === 1 ? "" : "s"} · ${pendingRevisions.length} pending`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={revisionTrend}><CartesianGrid stroke="#1c324f" strokeDasharray="3 3" /><XAxis dataKey="date" tick={{ fill: "#8ba2be", fontSize: 10 }} /><YAxis allowDecimals={false} tick={{ fill: "#8ba2be", fontSize: 10 }} /><Tooltip contentStyle={tooltipStyle} /><Legend /><Bar dataKey="completed" name="Completed" fill="#2dd4bf" /><Bar dataKey="pending" name="Pending" fill="#fbbf24" /></BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {!rangeAIError && <Card>
          <CardHeader><CardTitle>Revision summary</CardTitle><CardDescription>Based on stored revision statuses and scheduled/completed dates</CardDescription></CardHeader>
          <CardContent className="grid grid-cols-3 gap-3"><SmallMetric label="Completed" value={completedRevisions} /><SmallMetric label="Pending" value={pendingRevisions.length} /><SmallMetric label="Overdue" value={overdueRevisions} /></CardContent>
        </Card>}
        <Card>
          <CardHeader><CardTitle>Recent test history</CardTitle><CardDescription>Most recent recorded results within the selected range</CardDescription></CardHeader>
          <CardContent className="space-y-2">
            {testHistory.length === 0 ? <p className="text-xs text-[#8ba2be]">No test records in this range.</p> : testHistory.map((test) => (
              <div key={test.id} className="flex items-center justify-between gap-3 rounded-lg border border-[#1c324f] bg-[#0b1829] px-3 py-2">
                <div className="min-w-0"><p className="truncate text-xs font-medium text-slate-100">{test.test_name}</p><p className="text-[11px] text-[#8ba2be]">{test.test_date} · {test.subject_id ? subjectNames.get(test.subject_id) ?? "Subject" : test.test_type}</p></div>
                <Badge variant={test.percentage >= 75 ? "emerald" : test.percentage >= 50 ? "amber" : "rose"}>{Number(test.percentage).toFixed(1)}%</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>AI weak topics</CardTitle><CardDescription>Lowest topic accuracy from completed assessment answers in the selected range. Coding scores use the user&apos;s manual self-assessment.</CardDescription></CardHeader>
        <CardContent className="space-y-2">
          {aiWeakTopics.length === 0
            ? <p className="text-xs text-[#8ba2be]">No weak topics identified from completed AI assessments in this range.</p>
            : aiWeakTopics.map((item) => (
              <div key={item.topic} className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2">
                <span className="truncate text-xs">{item.topic} <span className="text-[#8ba2be]">· {item.count} response{item.count === 1 ? "" : "s"}</span></span>
                <Badge variant="amber">{item.percentage.toFixed(1)}%</Badge>
              </div>
            ))}
        </CardContent>
      </Card>

      <p className="text-[11px] leading-relaxed text-[#647f9f]">
        All figures come from your user-scoped Supabase records. Topic status changes before {formatDisplayDate(preparationStartDate, { month: "long", day: "numeric" })} are not counted as official progress; no planned task time is counted as study time.
      </p>
    </div>
  );
}

function MetricCard({ icon, label, value, detail }: { icon?: ReactNode; label: string; value: string; detail?: string }) {
  return (
    <Card><CardContent className="flex h-full items-start gap-3 p-4">
      {icon && <div className="rounded-lg border border-[#29466b] bg-[#142944] p-2 text-teal-300">{icon}</div>}
      <div className="min-w-0"><p className="text-xs text-[#8ba2be]">{label}</p><p className="mt-1 text-xl font-semibold text-white">{value}</p>{detail && <p className="mt-1 text-[11px] text-[#8ba2be]">{detail}</p>}</div>
    </CardContent></Card>
  );
}

function ChartCard({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <Card><CardHeader><CardTitle>{title}</CardTitle><CardDescription>{description}</CardDescription></CardHeader><CardContent><div className="h-64 min-w-0">{children}</div></CardContent></Card>;
}

function SmallMetric({ label, value }: { label: string; value: number }) {
  return <div className="rounded-lg border border-[#1c324f] bg-[#0b1829] p-3"><p className="text-[11px] text-[#8ba2be]">{label}</p><p className="mt-1 text-lg font-semibold text-white">{value}</p></div>;
}

const selectClass = "h-9 rounded-lg border border-[#29466b] bg-[#0b1829] px-2 text-xs text-white";
const dateInputClass = "ml-1 h-9 rounded-lg border border-[#29466b] bg-[#0b1829] px-2 text-xs text-white";
