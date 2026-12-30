import { redirect } from "next/navigation";
import { RevisionTrackerClient } from "@/components/revisions/revision-tracker-client";
import { PageHeader } from "@/components/ui/page-header";
import { formatSupabaseError, isInvalidRefreshTokenError } from "@/lib/supabase/errors";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { readAllPages } from "@/lib/supabase/read-all-pages";
import { createClient } from "@/lib/supabase/server";
import type { Revision, Subject, Topic, UserSettings } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function RevisionsPage() {
  const configured = isSupabaseConfigured();
  let userId: string | null = null;
  let revisions: Revision[] = [];
  let subjects: Subject[] = [];
  let topics: Topic[] = [];
  let intervals = [1, 3, 7, 14, 30];
  let loadError: string | null = null;
  if (configured) {
    const supabase = await createClient();
    if (supabase) {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError && isInvalidRefreshTokenError(userError)) redirect("/login?error=session_expired&redirectedFrom=/revisions");
      if (userError) loadError = `Could not verify your session: ${userError.message}`;
      else if (user) {
        userId = user.id;
        const [revisionResult, subjectResult, topicResult, settingsResult] = await Promise.all([
          readAllPages<Revision>(async (from, to) => { const { data, error } = await supabase.from("revisions").select("*").eq("user_id", user.id).order("scheduled_date").order("id").range(from, to); return { data: data as Revision[] | null, error }; }),
          readAllPages<Subject>(async (from, to) => { const { data, error } = await supabase.from("subjects").select("*").eq("user_id", user.id).order("name").range(from, to); return { data: data as Subject[] | null, error }; }),
          readAllPages<Topic>(async (from, to) => { const { data, error } = await supabase.from("topics").select("*").eq("user_id", user.id).order("name").range(from, to); return { data: data as Topic[] | null, error }; }),
          supabase.from("user_settings").select("revision_intervals_days").eq("user_id", user.id).maybeSingle(),
        ]);
        const firstError = revisionResult.error || subjectResult.error || topicResult.error || settingsResult.error;
        if (firstError) loadError = `Could not load revisions — ${formatSupabaseError(firstError)}`;
        else {
          revisions = revisionResult.data;
          subjects = subjectResult.data;
          topics = topicResult.data;
          intervals = (settingsResult.data as Pick<UserSettings, "revision_intervals_days"> | null)?.revision_intervals_days ?? intervals;
        }
      }
    }
  }
  return (
    <div className="space-y-6">
      <PageHeader title="Revision Tracker" description="Schedule topic reviews, complete revisions explicitly, and track overdue work." badge={configured && userId ? "Cloud Synced" : undefined} />
      <RevisionTrackerClient isConfigured={configured} userId={userId} initialRevisions={revisions} subjects={subjects} topics={topics} intervals={intervals} initialError={loadError} />
    </div>
  );
}
