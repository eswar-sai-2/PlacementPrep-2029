"use client";

import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Download,
  Eye,
  EyeOff,
  FileDown,
  LockKeyhole,
  LogOut,
  Save,
  ShieldAlert,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { createClient } from "@/lib/supabase/client";
import { formatSupabaseError } from "@/lib/supabase/errors";
import { DEFAULT_ROADMAP_START_DATE } from "@/lib/constants/defaults";
import { formatMinutes } from "@/lib/utils/dates";
import type { Profile, StudySession, Subject, UserSettings } from "@/types/database";

interface SettingsDashboardClientProps {
  isConfigured: boolean;
  userId: string | null;
  email: string | null;
  initialProfile: Profile | null;
  initialSettings: UserSettings | null;
  initialSubjects: Subject[];
  initialSessions: StudySession[];
  initialError: string | null;
}

type SubjectGoal = { daily_minutes: string; weekly_minutes: string };

const weekdays = [
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
  { value: 7, label: "Sunday" },
];

const timezones = [
  "UTC", "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo",
  "Australia/Sydney", "Europe/London", "Europe/Paris", "America/Los_Angeles",
  "America/Chicago", "America/New_York",
];

const exportTables = [
  { name: "profiles", ownerColumn: "id" },
  { name: "user_settings", ownerColumn: "user_id" },
  { name: "subjects", ownerColumn: "user_id" },
  { name: "roadmap_weeks", ownerColumn: "user_id" },
  { name: "roadmap_days", ownerColumn: "user_id" },
  { name: "topics", ownerColumn: "user_id" },
  { name: "tasks", ownerColumn: "user_id" },
  { name: "task_reschedule_history", ownerColumn: "user_id" },
  { name: "study_sessions", ownerColumn: "user_id" },
  { name: "learning_resources", ownerColumn: "user_id" },
  { name: "youtube_videos", ownerColumn: "user_id" },
  { name: "notes", ownerColumn: "user_id" },
  { name: "test_results", ownerColumn: "user_id" },
  { name: "revisions", ownerColumn: "user_id" },
] as const;

function initialGoals(subjects: Subject[], settings: UserSettings | null): Record<string, SubjectGoal> {
  const stored = settings?.subject_goals ?? {};
  return Object.fromEntries(subjects.map((subject) => {
    const goal = stored[subject.id] ?? {};
    return [subject.id, {
      daily_minutes: typeof goal.daily_minutes === "number" ? String(goal.daily_minutes) : "",
      weekly_minutes: typeof goal.weekly_minutes === "number" ? String(goal.weekly_minutes) : "",
    }];
  }));
}

function timezoneDate(timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function weekStart(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));
  value.setUTCDate(value.getUTCDate() - ((value.getUTCDay() + 6) % 7));
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function csvCell(value: unknown) {
  const text = value === null || value === undefined
    ? ""
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);
  const safe = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

function toCsv(rows: Record<string, unknown>[]) {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  if (!columns.length) return "";
  return [
    columns.map(csvCell).join(","),
    ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(",")),
  ].join("\r\n");
}

export function SettingsDashboardClient({
  isConfigured,
  userId,
  email,
  initialProfile,
  initialSettings,
  initialSubjects,
  initialSessions,
  initialError,
}: SettingsDashboardClientProps) {
  const router = useRouter();
  const [profile, setProfile] = useState(initialProfile);
  const [fullName, setFullName] = useState(initialProfile?.full_name ?? "");
  const [subjects] = useState(initialSubjects);
  const [sessions] = useState(initialSessions);
  const [dailyTarget, setDailyTarget] = useState(String(initialSettings?.daily_study_target_minutes ?? 120));
  const [startTime, setStartTime] = useState((initialSettings?.preferred_start_time ?? "18:00").slice(0, 5));
  const [timezone, setTimezone] = useState(initialSettings?.preferred_timezone ?? "Asia/Kolkata");
  const [learningDays, setLearningDays] = useState(initialSettings?.learning_days ?? [1, 2, 3, 4, 5, 6]);
  const [revisionDay, setRevisionDay] = useState(String(initialSettings?.weekly_revision_day ?? 7));
  const [goals, setGoals] = useState(() => initialGoals(initialSubjects, initialSettings));
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [error, setError] = useState(initialError);
  const [success, setSuccess] = useState<string | null>(null);

  const today = useMemo(() => {
    try {
      return timezoneDate(timezone);
    } catch {
      return timezoneDate("UTC");
    }
  }, [timezone]);
  const thisWeekStart = weekStart(today);

  const actualStudy = useMemo(() => {
    const totals = new Map<string, { today: number; week: number }>();
    for (const session of sessions) {
      if (!session.subject_id) continue;
      const current = totals.get(session.subject_id) ?? { today: 0, week: 0 };
      if (session.session_date === today) current.today += session.duration_minutes;
      if (session.session_date >= thisWeekStart && session.session_date <= today) current.week += session.duration_minutes;
      totals.set(session.subject_id, current);
    }
    return totals;
  }, [sessions, today, thisWeekStart]);

  async function authenticatedClient() {
    const supabase = createClient();
    if (!supabase) throw new Error("Supabase is not configured.");
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user || user.id !== userId) {
      throw new Error(authError?.message ?? "Your session changed. Sign in again and retry.");
    }
    return { supabase, user };
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = fullName.trim().replace(/\s+/g, " ");
    if (!name) {
      setError("Enter your full name.");
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await authenticatedClient();
      const { data, error: updateError } = await supabase
        .from("profiles")
        .update({ full_name: name })
        .eq("id", user.id)
        .select("*")
        .single();
      if (updateError) throw new Error(formatSupabaseError(updateError));
      setProfile(data as Profile);
      setFullName(name);
      setSuccess("Profile name saved.");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the profile.");
    } finally {
      setBusy(false);
    }
  }

  async function savePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const daily = Number(dailyTarget);
    const revision = Number(revisionDay);
    if (!Number.isInteger(daily) || daily < 1 || daily > 960) {
      setError("Daily study goal must be a whole number from 1 to 960 minutes.");
      return;
    }
    if (!Number.isInteger(revision) || revision < 1 || revision > 7) {
      setError("Choose a valid weekly revision day.");
      return;
    }
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone });
    } catch {
      setError("Choose a valid time zone.");
      return;
    }

    const subjectGoals: Record<string, { daily_minutes?: number; weekly_minutes?: number }> = {};
    for (const subject of subjects) {
      const values = goals[subject.id] ?? { daily_minutes: "", weekly_minutes: "" };
      const dailyMinutes = values.daily_minutes.trim() === "" ? null : Number(values.daily_minutes);
      const weeklyMinutes = values.weekly_minutes.trim() === "" ? null : Number(values.weekly_minutes);
      if (
        (dailyMinutes !== null && (!Number.isInteger(dailyMinutes) || dailyMinutes < 0 || dailyMinutes > 960)) ||
        (weeklyMinutes !== null && (!Number.isInteger(weeklyMinutes) || weeklyMinutes < 0 || weeklyMinutes > 6720))
      ) {
        setError(`Goals for ${subject.name} must be whole minutes (daily: 0–960, weekly: 0–6720).`);
        return;
      }
      if (dailyMinutes !== null || weeklyMinutes !== null) {
        subjectGoals[subject.id] = {
          ...(dailyMinutes !== null ? { daily_minutes: dailyMinutes } : {}),
          ...(weeklyMinutes !== null ? { weekly_minutes: weeklyMinutes } : {}),
        };
      }
    }

    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await authenticatedClient();
      const { error: updateError } = await supabase
        .from("user_settings")
        .upsert({
          user_id: user.id,
          roadmap_start_date: initialSettings?.roadmap_start_date ?? DEFAULT_ROADMAP_START_DATE,
          daily_study_target_minutes: daily,
          preferred_start_time: startTime,
          learning_days: [...learningDays].sort((a, b) => a - b),
          weekly_revision_day: revision,
          preferred_timezone: timezone,
          subject_goals: subjectGoals,
        }, { onConflict: "user_id" });
      if (updateError) throw new Error(formatSupabaseError(updateError));
      setSuccess("Study preferences and subject goals saved.");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save study preferences.");
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password.length < 8) {
      setError("Choose a password with at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The password confirmation does not match.");
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase } = await authenticatedClient();
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw new Error(updateError.message);
      setPassword("");
      setConfirmPassword("");
      setSuccess("Password updated successfully.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update the password.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError(null);
    try {
      const { supabase } = await authenticatedClient();
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw new Error(signOutError.message);
      router.push("/login");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not sign out.");
      setBusy(false);
    }
  }

  async function downloadExport(kind: "notes" | "tasks" | "tests" | "topics" | "all") {
    setExportBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await authenticatedClient();
      if (kind === "all") {
        const exported: Record<string, unknown[]> = {};
        for (const table of exportTables) {
          const tableRows: Record<string, unknown>[] = [];
          let offset = 0;
          const pageSize = 500;
          while (true) {
            const { data, error: queryError } = await supabase
              .from(table.name)
              .select("*")
              .eq(table.ownerColumn, user.id)
              .order("id")
              .range(offset, offset + pageSize - 1);
            if (queryError) throw new Error(`Could not export ${table.name}: ${formatSupabaseError(queryError)}`);
            const page = (data ?? []) as Record<string, unknown>[];
            tableRows.push(...page);
            if (page.length < pageSize) break;
            offset += pageSize;
          }
          exported[table.name] = tableRows;
        }
        downloadFile(`placementprep-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({
          exported_at: new Date().toISOString(),
          user_id: user.id,
          tables: exported,
        }, null, 2), "application/json");
      } else {
        const table = kind === "notes" ? "notes" : kind === "tasks" ? "tasks" : kind === "tests" ? "test_results" : "topics";
        const rows: Record<string, unknown>[] = [];
        let offset = 0;
        const pageSize = 500;
        while (true) {
          const { data, error: queryError } = await supabase
            .from(table)
            .select("*")
            .eq("user_id", user.id)
            .order("id")
            .range(offset, offset + pageSize - 1);
          if (queryError) throw new Error(`Could not export ${table}: ${formatSupabaseError(queryError)}`);
          const page = (data ?? []) as Record<string, unknown>[];
          rows.push(...page);
          if (page.length < pageSize) break;
          offset += pageSize;
        }
        const format = kind === "notes" ? "json" : "csv";
        const content = format === "json" ? JSON.stringify(rows, null, 2) : toCsv(rows);
        downloadFile(`placementprep-${table}-${new Date().toISOString().slice(0, 10)}.${format}`, content, format === "json" ? "application/json" : "text/csv;charset=utf-8");
      }
      setSuccess("Your export has been generated in this browser.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not generate the export.");
    } finally {
      setExportBusy(false);
    }
  }

  if (!isConfigured) {
    return <EmptyState icon={<AlertCircle className="h-5 w-5" />} title="Supabase setup required" description="Connect Supabase to manage your account settings and export private records." action={<Link href="#supabase-setup" className="text-sm text-teal-300 underline">Open setup instructions</Link>} />;
  }
  if (!userId) {
    return <EmptyState icon={<AlertCircle className="h-5 w-5 text-amber-400" />} title="Sign in to manage settings" description="Profile, preferences, and exports are available to your authenticated account." action={<Link href="/login?redirectedFrom=/settings" className="text-sm text-teal-300 underline">Sign in</Link>} />;
  }
  if (initialError) {
    return <div role="alert" className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-sm text-rose-200"><p>{initialError}</p><p className="mt-2 text-xs">Settings are not editable until the authenticated records load successfully.</p><Button variant="outline" size="sm" className="mt-3" onClick={() => router.refresh()}>Retry loading settings</Button></div>;
  }

  return (
    <div className="space-y-5">
      {error && <Notice kind="error" onDismiss={() => setError(null)}>{error}</Notice>}
      {success && <Notice kind="success" onDismiss={() => setSuccess(null)}>{success}</Notice>}

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><UserRound className="h-4 w-4 text-teal-300" />Profile settings</CardTitle><CardDescription>Your profile name is stored in your RLS-protected profile row. Email is managed by Supabase Auth.</CardDescription></CardHeader>
        <CardContent>
          <form onSubmit={saveProfile} className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
            <Field label="Full name"><input value={fullName} onChange={(event) => setFullName(event.target.value)} className={inputClass} maxLength={120} required /></Field>
            <Field label="Account email"><input value={email ?? profile?.email ?? ""} readOnly className={`${inputClass} opacity-75`} /></Field>
            <Button type="submit" disabled={busy}><Save className="h-4 w-4" /> Save profile</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><ClockIcon />Study preferences</CardTitle><CardDescription>These preferences use the existing user_settings row and Stage 6 additions; saving does not alter planner tasks.</CardDescription></CardHeader>
        <CardContent>
          <form onSubmit={savePreferences} className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Daily study goal (minutes)"><input type="number" min={1} max={960} step={1} value={dailyTarget} onChange={(event) => setDailyTarget(event.target.value)} className={inputClass} required /></Field>
              <Field label="Preferred study start time"><input type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} className={inputClass} required /></Field>
              <Field label="Preferred time zone">
                <select value={timezone} onChange={(event) => setTimezone(event.target.value)} className={inputClass}>
                  {!timezones.includes(timezone) && <option value={timezone}>{timezone}</option>}
                  {timezones.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </Field>
              <Field label="Weekly revision day">
                <select value={revisionDay} onChange={(event) => setRevisionDay(event.target.value)} className={inputClass}>
                  {weekdays.map((day) => <option key={day.value} value={day.value}>{day.label}</option>)}
                </select>
              </Field>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-xs font-medium text-slate-300">Weekly study days</legend>
              <div className="flex flex-wrap gap-2">
                {weekdays.map((day) => (
                  <label key={day.value} className="flex items-center gap-2 rounded-lg border border-[#29466b] bg-[#0b1829] px-3 py-2 text-xs text-slate-200">
                    <input type="checkbox" checked={learningDays.includes(day.value)} onChange={() => setLearningDays((current) => current.includes(day.value) ? current.filter((value) => value !== day.value) : [...current, day.value])} className="accent-teal-400" />
                    {day.label}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="space-y-3 border-t border-[#1c324f] pt-4">
              <div><h3 className="text-sm font-semibold text-white">Subject goals</h3><p className="mt-1 text-xs text-[#8ba2be]">Set optional daily and weekly targets. Progress below uses actual recorded study sessions only.</p></div>
              {subjects.length === 0 ? <p className="text-xs text-[#8ba2be]">Add subjects in My Learning to configure goals.</p> : (
                <div className="space-y-3">
                  {subjects.map((subject) => {
                    const values = goals[subject.id] ?? { daily_minutes: "", weekly_minutes: "" };
                    const actual = actualStudy.get(subject.id) ?? { today: 0, week: 0 };
                    const dailyGoal = Number(values.daily_minutes) || 0;
                    const weeklyGoal = Number(values.weekly_minutes) || 0;
                    return (
                      <div key={subject.id} className="grid gap-3 rounded-xl border border-[#1c324f] bg-[#0b1829] p-3 md:grid-cols-[minmax(120px,1.2fr)_1fr_1fr_1fr_1fr] md:items-center">
                        <div className="min-w-0"><p className="truncate text-xs font-medium text-white">{subject.name}{subject.is_archived ? " (archived)" : ""}</p></div>
                        <Field label="Daily goal (min)"><input type="number" min={0} max={960} value={values.daily_minutes} onChange={(event) => setGoals((current) => ({ ...current, [subject.id]: { ...values, daily_minutes: event.target.value } }))} placeholder="Optional" className={compactInputClass} /></Field>
                        <Field label="Weekly goal (min)"><input type="number" min={0} max={6720} value={values.weekly_minutes} onChange={(event) => setGoals((current) => ({ ...current, [subject.id]: { ...values, weekly_minutes: event.target.value } }))} placeholder="Optional" className={compactInputClass} /></Field>
                        <ProgressValue label="Today actual" actual={actual.today} goal={dailyGoal} />
                        <ProgressValue label="This week actual" actual={actual.week} goal={weeklyGoal} />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="flex justify-end"><Button type="submit" disabled={busy}><Save className="h-4 w-4" /> Save study preferences</Button></div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><FileDown className="h-4 w-4 text-cyan-300" />Data export and backup</CardTitle><CardDescription>Downloads are generated in your browser from records returned under your authenticated user ID and existing RLS.</CardDescription></CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <ExportButton onClick={() => void downloadExport("notes")} busy={exportBusy} label="Export notes (JSON)" />
          <ExportButton onClick={() => void downloadExport("tasks")} busy={exportBusy} label="Export tasks (CSV)" />
          <ExportButton onClick={() => void downloadExport("tests")} busy={exportBusy} label="Export test results (CSV)" />
          <ExportButton onClick={() => void downloadExport("topics")} busy={exportBusy} label="Export learning topics (CSV)" />
          <ExportButton onClick={() => void downloadExport("all")} busy={exportBusy} label="Export complete account backup (JSON)" />
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><LockKeyhole className="h-4 w-4 text-teal-300" />Account security</CardTitle><CardDescription>Change your password through Supabase Auth. Email changes follow Supabase verification.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#1c324f] bg-[#0b1829] p-3">
              <div><p className="text-xs font-medium text-slate-200">Signed-in account</p><p className="mt-1 text-xs text-[#8ba2be]">{email ?? "Email not available"}</p></div>
              <Button variant="outline" size="sm" onClick={() => void signOut()} disabled={busy}><LogOut className="h-4 w-4" /> Sign out</Button>
            </div>
            <form onSubmit={changePassword} className="space-y-3">
              <Field label="New password">
                <div className="relative">
                  <input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} autoComplete="new-password" className={`${inputClass} pr-11`} />
                  <button type="button" onClick={() => setShowPassword((value) => !value)} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8ba2be]" aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                </div>
              </Field>
              <Field label="Confirm new password"><input type={showPassword ? "text" : "password"} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} autoComplete="new-password" className={inputClass} /></Field>
              <Button type="submit" variant="outline" disabled={busy || !password || !confirmPassword}><LockKeyhole className="h-4 w-4" /> Update password</Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-amber-300" />Account deletion</CardTitle><CardDescription>Account deletion affects all records and is intentionally not automated in this dashboard.</CardDescription></CardHeader>
          <CardContent className="space-y-3 text-xs leading-relaxed text-[#8ba2be]">
            <p>For safety, this app does not delete Supabase Auth users or cascade-delete data. Before requesting deletion, export a backup and contact the project administrator to verify account ownership and confirm the request through a secure process.</p>
            <p>No account data is removed by viewing this section.</p>
          </CardContent>
        </Card>
      </div>
      <p className="text-[11px] text-[#647f9f]">The current interface uses a fixed dark theme; theme selection is not supported. Study-session progress reflects recorded sessions, not planned task durations.</p>
    </div>
  );
}

function ProgressValue({ label, actual, goal }: { label: string; actual: number; goal: number }) {
  return <div><p className="text-[10px] text-[#8ba2be]">{label}</p><p className="mt-1 text-xs font-medium text-white">{formatMinutes(actual)}{goal ? ` / ${formatMinutes(goal)}` : ""}</p></div>;
}

function ExportButton({ onClick, busy, label }: { onClick: () => void; busy: boolean; label: string }) {
  return <Button type="button" variant="outline" className="justify-start" onClick={onClick} disabled={busy}><Download className="h-4 w-4" />{label}</Button>;
}

function ClockIcon() {
  return <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-teal-400/50 text-[10px] text-teal-300">◷</span>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-300">{label}</span>{children}</label>;
}

function Notice({ kind, children, onDismiss }: { kind: "error" | "success"; children: ReactNode; onDismiss: () => void }) {
  const successful = kind === "success";
  return <div role={successful ? "status" : "alert"} className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${successful ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200" : "border-rose-500/35 bg-rose-500/10 text-rose-200"}`}><span>{children}</span><button type="button" onClick={onDismiss} aria-label="Dismiss"><AlertCircle className="h-4 w-4" /></button></div>;
}

const inputClass = "h-10 w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white focus:border-teal-400 focus:outline-none";
const compactInputClass = "h-9 w-full rounded-lg border border-[#29466b] bg-[#07111f] px-2 text-xs text-white focus:border-teal-400 focus:outline-none";
