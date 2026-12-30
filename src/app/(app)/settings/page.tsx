import { redirect } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, Database, ShieldCheck, Terminal, XCircle } from "lucide-react";
import { SettingsDashboardClient } from "@/components/settings/settings-dashboard-client";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { formatSupabaseError, isInvalidRefreshTokenError } from "@/lib/supabase/errors";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { readAllPages } from "@/lib/supabase/read-all-pages";
import { createClient } from "@/lib/supabase/server";
import type { Profile, StudySession, Subject, UserSettings } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const configured = isSupabaseConfigured();
  let userId: string | null = null;
  let email: string | null = null;
  let profile: Profile | null = null;
  let settings: UserSettings | null = null;
  let subjects: Subject[] = [];
  let sessions: StudySession[] = [];
  let loadError: string | null = null;
  let url = "";

  if (configured) {
    const supabase = await createClient();
    if (supabase) {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError && isInvalidRefreshTokenError(userError)) {
        redirect("/login?error=session_expired&redirectedFrom=/settings");
      }
      if (userError) {
        loadError = `Could not verify your session: ${userError.message}`;
      } else if (user) {
        userId = user.id;
        email = user.email ?? null;
        const [
          { data: profileData, error: profileError },
          { data: settingsData, error: settingsError },
          subjectsResult,
          sessionsResult,
        ] = await Promise.all([
          supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
          supabase.from("user_settings").select("*").eq("user_id", user.id).maybeSingle(),
          readAllPages<Subject>(async (from, to) => {
            const { data, error } = await supabase.from("subjects").select("*").eq("user_id", user.id).order("sort_order").order("id").range(from, to);
            return { data: data as Subject[] | null, error };
          }),
          readAllPages<StudySession>(async (from, to) => {
            const { data, error } = await supabase.from("study_sessions").select("*").eq("user_id", user.id).order("id").range(from, to);
            return { data: data as StudySession[] | null, error };
          }),
        ]);

        const firstError = profileError || settingsError || subjectsResult.error || sessionsResult.error;
        if (firstError) {
          loadError = `Could not load settings — ${formatSupabaseError(firstError)}`;
        } else {
          profile = profileData as Profile | null;
          settings = settingsData as UserSettings | null;
          subjects = subjectsResult.data;
          sessions = sessionsResult.data;
        }
      }
    }
    url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & Account"
        description="Manage your profile, study schedule, subject goals, account security, and personal data exports."
        badge={configured && userId ? "Cloud Connected" : configured ? "Sign in required" : "Setup Required"}
      />

      <SettingsDashboardClient
        isConfigured={configured}
        userId={userId}
        email={email}
        initialProfile={profile}
        initialSettings={settings}
        initialSubjects={subjects}
        initialSessions={sessions}
        initialError={loadError}
      />

      <Card id="supabase-setup" className="scroll-mt-24">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2"><Database className="h-4 w-4 text-teal-400" /><CardTitle>Supabase Connection Status</CardTitle></div>
            <Badge variant={configured ? "emerald" : "amber"}>
              {configured ? <><CheckCircle2 className="h-3 w-3" /> Configured</> : <><XCircle className="h-3 w-3" /> Not Configured</>}
            </Badge>
          </div>
          <CardDescription>Personal records remain in Supabase PostgreSQL protected by the existing authenticated-user RLS policies.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-xl border border-[#1c324f] bg-[#0b1829] p-4 text-xs">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-[#8ba2be]">NEXT_PUBLIC_SUPABASE_URL</span>
              <span className="break-all font-mono text-slate-200">{configured ? url : "Not configured"}</span>
            </div>
            <div className="mt-2 flex flex-col gap-2 border-t border-[#1c324f] pt-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-[#8ba2be]">NEXT_PUBLIC_SUPABASE_ANON_KEY</span>
              <span className="font-mono text-slate-200">{configured ? "Present (public anon key)" : "Not configured"}</span>
            </div>
          </div>
          {!configured && (
            <p className="flex items-start gap-2 text-xs text-[#8ba2be]">
              <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-teal-300" />
              Copy <code>.env.example</code> to <code>.env.local</code>, set the Project URL and anon public key, and restart the development server. Never expose a service-role key.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            <div>
              <p className="text-sm font-medium text-white">Account-scoped database access</p>
              <p className="mt-0.5 text-xs text-[#8ba2be]">Every settings read and write is scoped to the authenticated user and remains subject to Supabase RLS.</p>
            </div>
          </div>
          {!userId && <Link href="/login?redirectedFrom=/settings" className="text-xs font-medium text-teal-300 hover:underline">Sign in</Link>}
        </CardContent>
      </Card>
    </div>
  );
}
