import { redirect } from "next/navigation";
import { LearningLibraryClient } from "@/components/learning/learning-library-client";
import { PageHeader } from "@/components/ui/page-header";
import { formatSupabaseError, isInvalidRefreshTokenError } from "@/lib/supabase/errors";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import type { Subject, Topic } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function LearningPage() {
  const configured = isSupabaseConfigured();
  let userId: string | null = null;
  let subjects: Subject[] = [];
  let topics: Topic[] = [];
  let loadError: string | null = null;

  if (configured) {
    const supabase = await createClient();
    if (supabase) {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError && isInvalidRefreshTokenError(userError)) {
        redirect("/login?error=session_expired&redirectedFrom=/learning");
      }
      if (userError) {
        loadError = `Could not verify your session: ${userError.message}`;
      } else if (user) {
        userId = user.id;
        const [
          { data: subjectData, error: subjectError },
          { data: topicData, error: topicError },
        ] = await Promise.all([
          supabase
            .from("subjects")
            .select("*")
            .eq("user_id", user.id)
            .order("sort_order")
            .order("name"),
          supabase
            .from("topics")
            .select("*")
            .eq("user_id", user.id)
            .order("name"),
        ]);

        const firstError = subjectError || topicError;
        if (firstError) {
          loadError = `Could not load learning data — ${formatSupabaseError(firstError)}`;
        } else {
          subjects = (subjectData ?? []) as Subject[];
          topics = (topicData ?? []) as Topic[];
        }
      }
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Learning"
        description="Organize subjects and topics, set learning goals, and track your real progress and study time."
        badge={configured && userId ? "Cloud Synced" : undefined}
      />
      <LearningLibraryClient
        isConfigured={configured}
        userId={userId}
        initialSubjects={subjects}
        initialTopics={topics}
        initialError={loadError}
      />
    </div>
  );
}
