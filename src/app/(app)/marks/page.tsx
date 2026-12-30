import { redirect } from "next/navigation";
import { TestResultsClient } from "@/components/marks/test-results-client";
import { PageHeader } from "@/components/ui/page-header";
import { formatSupabaseError, isInvalidRefreshTokenError } from "@/lib/supabase/errors";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { readAllPages } from "@/lib/supabase/read-all-pages";
import { createClient } from "@/lib/supabase/server";
import type { Subject, TestResult, Topic } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function MarksPage() {
  const configured = isSupabaseConfigured();
  let userId: string | null = null;
  let tests: TestResult[] = [];
  let subjects: Subject[] = [];
  let topics: Topic[] = [];
  let loadError: string | null = null;
  if (configured) {
    const supabase = await createClient();
    if (supabase) {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError && isInvalidRefreshTokenError(userError)) redirect("/login?error=session_expired&redirectedFrom=/marks");
      if (userError) loadError = `Could not verify your session: ${userError.message}`;
      else if (user) {
        userId = user.id;
        const [testResult, subjectResult, topicResult] = await Promise.all([
          readAllPages<TestResult>(async (from, to) => { const { data, error } = await supabase.from("test_results").select("*").eq("user_id", user.id).order("test_date", { ascending: false }).order("id").range(from, to); return { data: data as TestResult[] | null, error }; }),
          readAllPages<Subject>(async (from, to) => { const { data, error } = await supabase.from("subjects").select("*").eq("user_id", user.id).order("name").range(from, to); return { data: data as Subject[] | null, error }; }),
          readAllPages<Topic>(async (from, to) => { const { data, error } = await supabase.from("topics").select("*").eq("user_id", user.id).order("name").range(from, to); return { data: data as Topic[] | null, error }; }),
        ]);
        const firstError = testResult.error || subjectResult.error || topicResult.error;
        if (firstError) loadError = `Could not load test records — ${formatSupabaseError(firstError)}`;
        else { tests = testResult.data; subjects = subjectResult.data; topics = topicResult.data; }
      }
    }
  }
  return (
    <div className="space-y-6">
      <PageHeader title="Marks & Tests" description="Record test scores, calculate real percentages, and track your performance history." badge={configured && userId ? "Cloud Synced" : undefined} />
      <TestResultsClient isConfigured={configured} userId={userId} initialTests={tests} subjects={subjects} topics={topics} initialError={loadError} />
    </div>
  );
}
