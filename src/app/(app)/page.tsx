import Link from "next/link";
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  Layers,
  Map as MapIcon,
  Plus,
  RotateCcw,
  Target,
  TrendingUp,
  PlaySquare,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  DEFAULT_DAILY_ALLOCATION,
  DEFAULT_PROFILE,
  DEFAULT_ROADMAP_START_DATE,
  DEFAULT_DAILY_TARGET_MINUTES,
  PREPARATION_TIME_ZONE,
} from "@/lib/constants/defaults";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  formatSupabaseError,
  isInvalidRefreshTokenError,
} from "@/lib/supabase/errors";
import { getServerProfile, getServerUser } from "@/lib/supabase/server";
import { classifyRescheduledTasks } from "@/lib/tasks/reschedule-classification";
import {
  addDays,
  diffDays,
  formatDisplayDate,
  formatMinutes,
  getPreparationPosition,
  getTodayString,
} from "@/lib/utils/dates";

export const dynamic = "force-dynamic";

const QUICK_ACTIONS = [
  { label: "Add Task", href: "/planner?new=1", icon: Plus },
  { label: "Add Topic", href: "/learning", icon: BookOpen },
  { label: "Add YouTube Video", href: "/videos", icon: PlaySquare },
  { label: "Add Notes", href: "/notes", icon: FileText },
  { label: "Add Test Marks", href: "/marks", icon: ClipboardCheck },
  { label: "Start Revision", href: "/revisions", icon: RotateCcw },
];

function isOfficialCompletion(
  task: { status: string; completed_at: string | null },
  preparationStartDate: string
) {
  return task.status === "Completed" &&
    task.completed_at !== null &&
    Date.parse(task.completed_at) >= Date.parse(`${preparationStartDate}T00:00:00+05:30`);
}

export default async function DashboardPage() {
  const configured = isSupabaseConfigured();
  const todayStr = getTodayString();

  let greetingName = "there";
  let preparationStartDate = DEFAULT_ROADMAP_START_DATE;
  let dailyStudyTargetMinutes = DEFAULT_DAILY_TARGET_MINUTES;
  let preparationEndDate = addDays(preparationStartDate, 83);
  let preparationStarted = todayStr >= preparationStartDate;

  // Real metrics (always null/0 until real DB records exist — never faked!)
  let totalScheduledTasks = 0;
  let totalCompletedTasks = 0;
  let todayPlannedCount = 0;
  let todayCompletedCount = 0;
  let pendingOverdueCount = 0;
  let totalStudyMinutes = 0;
  let recentTestsCount = 0;
  let upcomingRevisionsCount = 0;
  let recentVideosCount = 0;
  let dbError: string | null = null;
  let rescheduleHistoryWarning: string | null = null;
  let weekTaskRecords: Array<{
    id: string;
    title: string;
    activity_slot: string;
    scheduled_date: string;
    status: string;
    actual_duration_minutes: number;
    completed_at: string | null;
    reschedule_count: number;
    original_scheduled_date: string;
  }> = [];

  if (configured) {
    const { supabase, user, error: userError } = await getServerUser();
    if (supabase) {
      if (userError && isInvalidRefreshTokenError(userError)) {
        redirect("/login?error=session_expired&redirectedFrom=/");
      } else if (userError) {
        dbError = `Could not verify your session: ${userError.message}`;
      } else if (user) {
        const { data: settings, error: settingsError } = await supabase
          .from("user_settings")
          .select("roadmap_start_date,daily_study_target_minutes")
          .eq("user_id", user.id)
          .maybeSingle();
        if (settingsError) dbError = `Could not load preparation settings: ${formatSupabaseError(settingsError)}`;
        if (settings?.roadmap_start_date) preparationStartDate = settings.roadmap_start_date;
        if (settings?.daily_study_target_minutes) dailyStudyTargetMinutes = settings.daily_study_target_minutes;
        preparationEndDate = addDays(preparationStartDate, 83);
        preparationStarted = todayStr >= preparationStartDate;

        const weekOffset = preparationStarted
          ? Math.floor(diffDays(preparationStartDate, todayStr) / 7)
          : 0;
        const officialWeekStart = addDays(preparationStartDate, weekOffset * 7);
        const officialWeekEnd = addDays(officialWeekStart, 6);
        const [
          profile,
          { data: scheduledTasks, error: scheduledTasksError },
          { data: currentWeekTasks, error: currentWeekTasksError },
          { data: sessions, error: sessionsError },
          { count: testsCount, error: testsError },
          { count: revCount, error: revError },
          { count: vidCount, error: vidError },
        ] = await Promise.all([
          getServerProfile(user.id),
          supabase
            .from("tasks")
            .select("id,status,scheduled_date,completed_at,actual_duration_minutes,reschedule_count,original_scheduled_date")
            .eq("user_id", user.id)
            .gte("scheduled_date", preparationStartDate)
            .lte("scheduled_date", preparationEndDate),
          supabase
            .from("tasks")
            .select("id,title,activity_slot,scheduled_date,status,actual_duration_minutes,completed_at,reschedule_count,original_scheduled_date")
            .eq("user_id", user.id)
            .gte("scheduled_date", officialWeekStart)
            .lte("scheduled_date", officialWeekEnd)
            .order("scheduled_date")
            .order("sort_order"),
          supabase
            .from("study_sessions")
            .select("duration_minutes")
            .eq("user_id", user.id)
            .eq("session_date", todayStr),
          supabase
            .from("test_results")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id)
            .gte("test_date", preparationStartDate)
            .lte("test_date", todayStr),
          supabase
            .from("revisions")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id)
            .gte("scheduled_date", preparationStartDate)
            .in("status", ["Scheduled", "Needs Another Review"]),
          supabase
            .from("youtube_videos")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id),
        ]);

        const firstError = scheduledTasksError || currentWeekTasksError ||
          sessionsError || testsError || revError || vidError;
        if (firstError) {
          dbError = formatSupabaseError(firstError);
        }

        if (profile?.full_name) {
          greetingName = profile.full_name.split(" ")[0];
        } else if (user.email) {
          greetingName = user.email.split("@")[0];
        }

        const periodTasks = scheduledTasks ?? [];
        const candidates = new Map<string, {
          id: string;
          reschedule_count: number;
          scheduled_date: string;
          original_scheduled_date: string;
        }>();
        for (const task of [...periodTasks, ...(currentWeekTasks ?? [])]) {
          candidates.set(task.id, {
            id: task.id,
            reschedule_count: task.reschedule_count,
            scheduled_date: task.scheduled_date,
            original_scheduled_date: task.original_scheduled_date,
          });
        }
        const classification = await classifyRescheduledTasks(
          supabase,
          user.id,
          [...candidates.values()],
          preparationStartDate
        );
        const excludedTaskIds = new Set([
          ...classification.preStartTaskIds,
          ...classification.unclassifiedTaskIds,
        ]);
        if (classification.preStartTaskIds.size > 0) {
          rescheduleHistoryWarning = `${classification.preStartTaskIds.size} task(s) rescheduled before your preparation start date are kept in the Planner but excluded from official totals.`;
        }
        if (classification.unclassifiedTaskIds.size > 0) {
          rescheduleHistoryWarning = `${classification.unclassifiedTaskIds.size} rescheduled task(s) could not be reliably classified and are excluded from official totals.`;
        }
        if (classification.error) {
          rescheduleHistoryWarning = `Reschedule history could not be loaded; affected tasks are excluded from official totals. ${formatSupabaseError(classification.error)}`;
        }
        const officialTasks = periodTasks.filter((task) => !excludedTaskIds.has(task.id));
        totalScheduledTasks = officialTasks.length;
        totalCompletedTasks = officialTasks.filter(
          (task) => isOfficialCompletion(task, preparationStartDate)
        ).length;
        pendingOverdueCount = officialTasks.filter(
          (task) => task.scheduled_date < todayStr && !isOfficialCompletion(task, preparationStartDate)
        ).length;
        weekTaskRecords = (currentWeekTasks ?? []).filter((task) => !excludedTaskIds.has(task.id));
        const todayTasks = weekTaskRecords.filter((task) => task.scheduled_date === todayStr);
        todayPlannedCount = todayTasks.length;
        todayCompletedCount = todayTasks.filter((task) => isOfficialCompletion(task, preparationStartDate)).length;

        if (sessions && sessions.length > 0) {
          totalStudyMinutes = sessions.reduce((acc, s) => acc + (s.duration_minutes || 0), 0);
        } else if (currentWeekTasks) {
          totalStudyMinutes = todayTasks.reduce(
            (acc, task) => acc + (
              isOfficialCompletion(task, preparationStartDate) ? task.actual_duration_minutes || 0 : 0
            ),
            0
          );
        }

        recentTestsCount = testsCount ?? 0;
        upcomingRevisionsCount = revCount ?? 0;
        recentVideosCount = vidCount ?? 0;
      }
    }
  }

  const prepPosition = getPreparationPosition(preparationStartDate, todayStr);
  const startLabelShort = formatDisplayDate(preparationStartDate, { month: "long", day: "numeric" });
  const startLabelFull = formatDisplayDate(preparationStartDate, { month: "long", day: "numeric", year: "numeric" });
  const overallProgress =
    preparationStarted && totalScheduledTasks > 0
      ? Math.round((totalCompletedTasks / totalScheduledTasks) * 100)
      : null;
  const weeklyTasks = weekTaskRecords;
  const todayTasks = weeklyTasks.filter((task) => task.scheduled_date === todayStr);
  const weeklyCompletedTasks = weeklyTasks.filter((task) => isOfficialCompletion(task, preparationStartDate)).length;
  const weeklyCompletion = preparationStarted && weeklyTasks.length
    ? Math.round((weeklyCompletedTasks / weeklyTasks.length) * 100)
    : null;

  return (
    <div className="space-y-6">
      {dbError && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{dbError}</span>
        </div>
      )}
      {rescheduleHistoryWarning && (
        <div role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
          {rescheduleHistoryWarning}
        </div>
      )}

      {/* Welcome Banner */}
      <section className="rounded-2xl border border-[#1c324f] bg-[#0f2036] p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="teal">
                {!preparationStarted
                  ? `Starts in ${prepPosition.daysUntilStart} day${prepPosition.daysUntilStart === 1 ? "" : "s"}`
                  : `Week ${prepPosition.weekNumber} · Day ${prepPosition.dayNumber}`}
              </Badge>
              <Badge variant="default">
                <Calendar className="h-3 w-3" />
                {formatDisplayDate(todayStr)}
              </Badge>
            </div>
            <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
              Welcome back, {greetingName}
            </h2>
            <p className="max-w-2xl text-sm text-[#8ba2be]">
              {DEFAULT_PROFILE.degree} {DEFAULT_PROFILE.branch.includes("AIML") ? "AIML" : DEFAULT_PROFILE.branch} · {DEFAULT_PROFILE.university} · Class of {DEFAULT_PROFILE.graduation_year}. Track your real daily progress, build strong fundamentals, and prepare steadily for AI & software engineering placements.
            </p>
            <p className="pt-1 text-sm font-semibold text-teal-200">
              Placement Preparation Starts: {formatDisplayDate(preparationStartDate, { month: "long", day: "numeric", year: "numeric" })}
            </p>
            <p className="text-xs text-[#8ba2be]">
              {preparationStarted
                ? `Official preparation day ${prepPosition.dayNumber}, week ${prepPosition.weekNumber} · dates use ${PREPARATION_TIME_ZONE}.`
                : `Launch countdown: ${prepPosition.daysUntilStart} day${prepPosition.daysUntilStart === 1 ? "" : "s"} remaining. You can test all features now; pre-launch activity is excluded from official progress.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/roadmap"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#29466b] bg-[#142944] px-4 text-xs font-medium text-slate-100 transition-colors hover:bg-[#1c3657]"
            >
              <MapIcon className="h-3.5 w-3.5 text-teal-400" />
              View Roadmap
            </Link>
            <Link
              href="/planner"
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-teal-500 px-4 text-xs font-semibold text-[#050c16] transition-colors hover:bg-teal-400"
            >
              <CalendarCheck className="h-3.5 w-3.5" />
              Open Daily Planner
            </Link>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="mt-5 border-t border-[#1c324f] pt-4">
          <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#647f9f]">
            Quick Actions
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {QUICK_ACTIONS.map(({ label, href, icon: Icon }) => (
              <Link
                key={label}
                href={href}
                className="flex items-center gap-2 rounded-lg border border-[#1c324f] bg-[#0b1829] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-teal-500/40 hover:bg-[#142944] hover:text-white"
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-teal-400" />
                <span className="truncate">{label}</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Primary KPI Grid — strictly real DB records, never fake numbers */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title="Overall Roadmap Progress"
          value={!preparationStarted || overallProgress === null ? "—" : `${overallProgress}%`}
          subtitle={
            !preparationStarted
              ? `Official tracking starts ${startLabelShort}`
              : totalScheduledTasks === 0
              ? "No roadmap tasks initialized yet"
              : `${totalCompletedTasks} of ${totalScheduledTasks} tasks completed`
          }
          icon={<Target className="h-4 w-4 text-teal-400" />}
        />
        <KpiCard
          title="Today's Tasks"
          value={!preparationStarted ? "—" : todayPlannedCount === 0 ? "0 / 0" : `${todayCompletedCount} / ${todayPlannedCount}`}
          subtitle={
            !preparationStarted
              ? `Official tracking starts ${startLabelShort}`
              : todayPlannedCount === 0
              ? "No tasks scheduled for today"
              : `${todayPlannedCount - todayCompletedCount} remaining today`
          }
          icon={<CheckCircle2 className="h-4 w-4 text-cyan-400" />}
        />
        <KpiCard
          title="Pending & Overdue"
          value={preparationStarted ? String(pendingOverdueCount) : "—"}
          subtitle={
            !preparationStarted
              ? `Official tracking starts ${startLabelShort}`
              : pendingOverdueCount === 0
              ? "No overdue tasks recorded"
              : "Review and reschedule from Planner"
          }
          icon={
            <AlertCircle
              className={`h-4 w-4 ${
                pendingOverdueCount > 0 ? "text-amber-400" : "text-slate-400"
              }`}
            />
          }
        />
        <KpiCard
          title="Study Time Today"
          value={!preparationStarted ? "—" : totalStudyMinutes === 0 ? "0m" : formatMinutes(totalStudyMinutes)}
          subtitle={
            !preparationStarted
              ? `Official tracking starts ${startLabelShort}`
              : weeklyCompletion === null
              ? "Weekly completion: No data yet"
              : `Weekly completion: ${weeklyCompletion}%`
          }
          icon={<Clock className="h-4 w-4 text-violet-400" />}
        />
      </section>

      {preparationStarted && (
        <Card>
          <CardHeader>
            <CardTitle>Today&apos;s planned tasks</CardTitle>
            <CardDescription>
              {formatDisplayDate(todayStr)} · completed counts use recorded task status and completion time.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {todayTasks.length === 0 ? (
              <EmptyState
                icon={<CalendarCheck className="h-5 w-5" />}
                title="No tasks scheduled for today"
                description="Plan today in Daily Planner or check the roadmap."
                className="py-6"
              />
            ) : (
              <ul className="space-y-2">
                {todayTasks.map((task) => (
                  <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1c324f] bg-[#0b1829] px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-100">{task.title}</p>
                      <p className="mt-0.5 text-xs text-[#8ba2be]">{task.activity_slot}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 text-xs">
                      <span className={isOfficialCompletion(task, preparationStartDate) ? "text-emerald-300" : "text-[#8ba2be]"}>
                        {task.status === "Completed" && !isOfficialCompletion(task, preparationStartDate)
                          ? "Completed during testing"
                          : task.status}
                      </span>
                      <span className="text-slate-300">{formatMinutes(task.actual_duration_minutes)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {/* Charts Section — Honest empty states until real records exist */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-teal-400" />
              Weekly Study Hours
            </CardTitle>
            <CardDescription>
              Calculated from logged study sessions and task durations
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={<BarChart3 className="h-5 w-5" />}
              title="No study hours logged yet"
              description="Once you complete or time tasks in the Daily Planner, your real weekly study hours chart will appear here."
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-cyan-400" />
              Daily Task Completion
            </CardTitle>
            <CardDescription>
              Completed tasks divided by total scheduled tasks per day
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={<CalendarCheck className="h-5 w-5" />}
              title={
                totalScheduledTasks > 0
                  ? !preparationStarted
                    ? `${totalScheduledTasks} roadmap task${totalScheduledTasks === 1 ? "" : "s"} scheduled`
                    : `${totalCompletedTasks} of ${totalScheduledTasks} completed`
                  : "No scheduled tasks yet"
              }
              description={
                totalScheduledTasks > 0
                  ? !preparationStarted
                    ? `Official tracking starts ${startLabelFull}. Pre-launch activity is excluded from official progress.`
                    : "Open Analytics for detailed daily completion trends."
                  : configured
                    ? `Add your first task in Daily Planner (or initialize your 12-week roadmap starting ${startLabelFull}) to track daily completion.`
                    : `Connect Supabase and initialize your 12-week roadmap (starting ${startLabelFull}) to start tracking daily completion.`
              }
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-sky-400" />
              Topic-wise Progress
            </CardTitle>
            <CardDescription>
              Breakdown across DSA, Python, SQL, DBMS, Projects, and Aptitude
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={<BookOpen className="h-5 w-5" />}
              title="No topics recorded yet"
              description="Your topic completion status across subjects will be rendered here from real database entries."
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-emerald-400" />
              Test Performance
            </CardTitle>
            <CardDescription>
              Percentage trend across weekly tests, assessments, and contests
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={<ClipboardCheck className="h-5 w-5" />}
              title="No test marks recorded yet"
              description="Record your weekly tests and assessments in Marks & Tests to visualize your real score trend."
            />
          </CardContent>
        </Card>
      </section>

      {/* Bottom Overview Grid */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Recent Test Marks</CardTitle>
            <CardDescription>
              {recentTestsCount === 0
                ? "0 records saved"
                : `${recentTestsCount} test record(s) saved`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={<ClipboardCheck className="h-5 w-5" />}
              title="No tests added"
              description="Log your first weekly test or coding assessment to track marks and percentage."
              className="py-7"
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Upcoming Revisions</CardTitle>
            <CardDescription>
              {upcomingRevisionsCount === 0
                ? "0 revisions scheduled"
                : `${upcomingRevisionsCount} revision(s) pending`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={<RotateCcw className="h-5 w-5" />}
              title="No revisions scheduled"
              description="Topics you mark for revision (1, 3, 7, 14, 30 day suggestions) will appear here."
              className="py-7"
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recently Added Resources</CardTitle>
            <CardDescription>
              {recentVideosCount === 0
                ? "0 saved videos"
                : `${recentVideosCount} YouTube video(s) saved`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={<PlaySquare className="h-5 w-5" />}
              title="No resources saved yet"
              description="Save YouTube tutorials, documentation links, and notes connected to your topics."
              className="py-7"
            />
          </CardContent>
        </Card>
      </section>

      {/* Default 2-Hour Daily Allocation Blueprint */}
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Configured Daily Study Blueprint (2 Hours / Day)</CardTitle>
              <CardDescription>
                Default allocation · daily goal {dailyStudyTargetMinutes}m · official tracking starts {formatDisplayDate(preparationStartDate)}
              </CardDescription>
            </div>
            <Link
              href="/settings"
              className="text-xs font-medium text-teal-400 hover:underline"
            >
              Edit schedule →
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {DEFAULT_DAILY_ALLOCATION.map((block) => (
              <div
                key={block.slot}
                className="rounded-xl border border-[#1c324f] bg-[#0b1829] p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: block.accentColor }}
                  />
                  <span className="font-mono text-xs font-semibold text-slate-200">
                    {block.durationMinutes} min
                  </span>
                </div>
                <p className="mt-2.5 text-sm font-semibold text-white">
                  {block.slot}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#8ba2be]">
                  {block.description}
                </p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function KpiCard({
  title,
  value,
  subtitle,
  icon,
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-[#8ba2be]">{title}</p>
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#1c324f] bg-[#0b1829]">
            {icon}
          </div>
        </div>
        <p className="mt-3 text-2xl font-semibold tracking-tight text-white">
          {value}
        </p>
        <p className="mt-1 text-xs text-[#8ba2be]">{subtitle}</p>
      </CardContent>
    </Card>
  );
}
