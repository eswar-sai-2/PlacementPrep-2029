import { redirect } from "next/navigation";
import { YouTubeLibraryClient } from "@/components/videos/youtube-library-client";
import { PageHeader } from "@/components/ui/page-header";
import { formatSupabaseError, isInvalidRefreshTokenError } from "@/lib/supabase/errors";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import type { Subject, Topic, YouTubeVideo } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function VideosPage() {
  const configured = isSupabaseConfigured();
  let userId: string | null = null;
  let videos: YouTubeVideo[] = [];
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
        redirect("/login?error=session_expired&redirectedFrom=/videos");
      }
      if (userError) {
        loadError = `Could not verify your session: ${userError.message}`;
      } else if (user) {
        userId = user.id;
        const [
          { data: videoData, error: videoError },
          { data: subjectData, error: subjectError },
          { data: topicData, error: topicError },
        ] = await Promise.all([
          supabase
            .from("youtube_videos")
            .select("*")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false }),
          supabase
            .from("subjects")
            .select("*")
            .eq("user_id", user.id)
            .eq("is_archived", false)
            .order("sort_order")
            .order("name"),
          supabase
            .from("topics")
            .select("*")
            .eq("user_id", user.id)
            .order("name"),
        ]);

        const firstError = videoError || subjectError || topicError;
        if (firstError) {
          loadError = `Could not load YouTube library — ${formatSupabaseError(firstError)}`;
        } else {
          videos = (videoData ?? []) as YouTubeVideo[];
          subjects = (subjectData ?? []) as Subject[];
          topics = (topicData ?? []) as Topic[];
        }
      }
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="YouTube Library"
        description="Save videos by subject and learning topic, track watch status, and keep personal takeaways."
        badge={configured && userId ? "Cloud Synced" : undefined}
      />
      <YouTubeLibraryClient
        isConfigured={configured}
        userId={userId}
        initialVideos={videos}
        initialSubjects={subjects}
        initialTopics={topics}
        initialError={loadError}
      />
    </div>
  );
}
