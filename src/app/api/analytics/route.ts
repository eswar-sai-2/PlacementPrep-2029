import { NextResponse } from "next/server";
import { formatSupabaseError } from "@/lib/supabase/errors";
import { loadAnalyticsData, type AnalyticsDateRange } from "@/lib/analytics/data";
import { createClient } from "@/lib/supabase/server";
import { DEFAULT_ROADMAP_START_DATE } from "@/lib/constants/defaults";
import { getTodayString } from "@/lib/utils/dates";

export const dynamic = "force-dynamic";

const privateHeaders = { "Cache-Control": "private, no-store, max-age=0" };

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export async function GET(request: Request) {
  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503, headers: privateHeaders });
  }

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) {
    return NextResponse.json({ error: "Unable to verify your session. Please sign in again." }, { status: 401, headers: privateHeaders });
  }
  if (!user) {
    return NextResponse.json({ error: "Sign in to load analytics." }, { status: 401, headers: privateHeaders });
  }

  const params = new URL(request.url).searchParams;
  const all = params.get("all") === "true";
  let range: AnalyticsDateRange | null = null;
  if (!all) {
    const start = params.get("start");
    const end = params.get("end");
    if (!start || !end || !isValidDate(start) || !isValidDate(end) || start > end) {
      return NextResponse.json({ error: "Provide a valid analytics date range." }, { status: 400, headers: privateHeaders });
    }
    range = { start, end };
  }

  const { data: settings, error: settingsError } = await supabase
    .from("user_settings")
    .select("roadmap_start_date")
    .eq("user_id", user.id)
    .maybeSingle();
  if (settingsError) {
    return NextResponse.json(
      { error: `Could not load preparation settings — ${formatSupabaseError(settingsError)}` },
      { status: 500, headers: privateHeaders }
    );
  }
  const preparationStartDate = settings?.roadmap_start_date ?? DEFAULT_ROADMAP_START_DATE;
  const loadRange = range ?? { start: preparationStartDate, end: getTodayString() };
  const result = await loadAnalyticsData(
    supabase,
    user.id,
    loadRange,
    preparationStartDate
  );
  if (result.error) {
    return NextResponse.json(
      { error: `Could not load analytics — ${formatSupabaseError(result.error)}` },
      { status: 500, headers: privateHeaders }
    );
  }

  return NextResponse.json(
    {
      data: result.data,
      aiLoadError: result.aiError
        ? `AI assessment analytics are unavailable — ${formatSupabaseError(result.aiError)}. Apply migration 007 to enable them.`
        : null,
    },
    { headers: privateHeaders }
  );
}
