import { redirect } from "next/navigation";
import { NotesManagerClient } from "@/components/notes/notes-manager-client";
import { PageHeader } from "@/components/ui/page-header";
import { formatSupabaseError, isInvalidRefreshTokenError } from "@/lib/supabase/errors";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import type { Note, Subject, Topic } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function NotesPage() {
  const configured = isSupabaseConfigured();
  let userId: string | null = null;
  let notes: Note[] = [];
  let subjects: Subject[] = [];
  let topics: Topic[] = [];
  let noteCount = 0;
  let pinnedNoteCount = 0;
  let recentlyUpdatedCount = 0;
  let loadError: string | null = null;

  if (configured) {
    const supabase = await createClient();
    if (supabase) {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError && isInvalidRefreshTokenError(userError)) {
        redirect("/login?error=session_expired&redirectedFrom=/notes");
      }
      if (userError) {
        loadError = `Could not verify your session: ${userError.message}`;
      } else if (user) {
        userId = user.id;
        const recentCutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
        const [
          noteResult,
          { count: pinnedCount, error: pinnedError },
          { count: recentCount, error: recentError },
          { data: subjectData, error: subjectError },
          { data: topicData, error: topicError },
        ] = await Promise.all([
          supabase
            .from("notes")
            .select("id,user_id,subject_id,topic_id,title,content,tags,resource_links,is_pinned,created_at,updated_at", { count: "exact" })
            .eq("user_id", user.id)
            .order("updated_at", { ascending: false })
            .order("id")
            .range(0, 49),
          supabase
            .from("notes")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id)
            .eq("is_pinned", true),
          supabase
            .from("notes")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id)
            .gte("updated_at", recentCutoff),
          supabase
            .from("subjects")
            .select("id,user_id,name")
            .eq("user_id", user.id)
            .order("sort_order")
            .order("name"),
          supabase
            .from("topics")
            .select("id,user_id,subject_id,name")
            .eq("user_id", user.id)
            .order("name"),
        ]);

        const firstError = noteResult.error || pinnedError || recentError || subjectError || topicError;
        if (firstError) {
          loadError = `Could not load notes data — ${formatSupabaseError(firstError)}`;
        } else {
          notes = (noteResult.data ?? []) as Note[];
          noteCount = noteResult.count ?? 0;
          pinnedNoteCount = pinnedCount ?? 0;
          recentlyUpdatedCount = recentCount ?? 0;
          subjects = (subjectData ?? []) as Subject[];
          topics = (topicData ?? []) as Topic[];
        }
      }
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Notes"
        description="Create, organize, and manage your study notes."
        badge={configured && userId ? "Cloud Synced" : undefined}
      />
      <NotesManagerClient
        isConfigured={configured}
        userId={userId}
        initialNotes={notes}
        initialNoteCount={noteCount}
        initialPinnedNoteCount={pinnedNoteCount}
        initialRecentlyUpdatedCount={recentlyUpdatedCount}
        initialSubjects={subjects}
        initialTopics={topics}
        initialError={loadError}
      />
    </div>
  );
}
