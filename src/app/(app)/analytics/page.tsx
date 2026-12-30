import { redirect } from "next/navigation";
import { AnalyticsDashboard } from "@/components/analytics/analytics-dashboard";
import { loadAnalyticsData, type AnalyticsData } from "@/lib/analytics/data";
import { PageHeader } from "@/components/ui/page-header";
import { formatSupabaseError, isInvalidRefreshTokenError } from "@/lib/supabase/errors";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getServerUser } from "@/lib/supabase/server";
import { addDays, getTodayString } from "@/lib/utils/dates";
import { DEFAULT_ROADMAP_START_DATE } from "@/lib/constants/defaults";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const configured = isSupabaseConfigured();
  let userId: string | null = null;
  let analyticsData: AnalyticsData = {
    tasks: [],
    sessions: [],
    tests: [],
    revisions: [],
    topics: [],
    subjects: [],
    hasStudySessions: false,
    aiAssessments: [],
    aiQuestionStats: [],
    rescheduleHistoryWarning: null,
  };
  let loadError: string | null = null;
  let aiLoadError: string | null = null;
  let preparationStartDate = DEFAULT_ROADMAP_START_DATE;

  if (configured) {
    const { supabase, user, error: userError } = await getServerUser();
    if (supabase) {
      if (userError && isInvalidRefreshTokenError(userError)) {
        redirect("/login?error=session_expired&redirectedFrom=/analytics");
      }
      if (userError) {
        loadError = `Could not verify your session: ${userError.message}`;
      } else if (user) {
        userId = user.id;
        const today = getTodayString();
        const { data: settings, error: settingsError } = await supabase
          .from("user_settings")
          .select("roadmap_start_date")
          .eq("user_id", user.id)
          .maybeSingle();
        if (settings?.roadmap_start_date) preparationStartDate = settings.roadmap_start_date;
        const result = settingsError
          ? null
          : await loadAnalyticsData(
            supabase,
            user.id,
            { start: addDays(today, -89), end: today },
            preparationStartDate
          );
        if (settingsError) {
          loadError = `Could not load preparation settings — ${formatSupabaseError(settingsError)}`;
        } else if (result?.error) {
          loadError = `Could not load analytics — ${formatSupabaseError(result.error)}`;
        } else if (result) {
          analyticsData = result.data;
          if (result.aiError) {
            aiLoadError = `AI assessment analytics are unavailable — ${formatSupabaseError(result.aiError)}. Apply migration 007 to enable them.`;
          }
        }
      }
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics & Progress"
        description="Review study time, task completion, learning progress, test performance, and revisions from your recorded data."
        badge={configured && userId ? "Cloud Synced" : undefined}
      />
      <AnalyticsDashboard
        key={userId ?? "anonymous"}
        isConfigured={configured}
        userId={userId}
        data={analyticsData}
        preparationStartDate={preparationStartDate}
        aiLoadError={aiLoadError}
        initialError={loadError}
      />
    </div>
  );
}
