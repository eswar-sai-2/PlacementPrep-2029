import { redirect } from "next/navigation";
import { AIAssessmentClient } from "@/components/ai-assessment/ai-assessment-client";
import { PageHeader } from "@/components/ui/page-header";
import { formatSupabaseError, isInvalidRefreshTokenError } from "@/lib/supabase/errors";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { readAllPages } from "@/lib/supabase/read-all-pages";
import { createClient } from "@/lib/supabase/server";
import { getTodayString } from "@/lib/utils/dates";
import { DEFAULT_ROADMAP_START_DATE } from "@/lib/constants/defaults";
import type { AIAssessment, AIAssessmentQuestionStat, Subject, Topic } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function AIAssessmentPage() {
  const configured = isSupabaseConfigured();
  let userId: string | null = null;
  let subjects: Subject[] = [];
  let topics: Topic[] = [];
  let assessments: AIAssessment[] = [];
  let questionStats: AIAssessmentQuestionStat[] = [];
  let initialError: string | null = null;
  let today: string | null = null;
  let preparationStartDate = DEFAULT_ROADMAP_START_DATE;

  if (configured) {
    const supabase = await createClient();
    if (supabase) {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError && isInvalidRefreshTokenError(authError)) {
        redirect("/login?error=session_expired&redirectedFrom=/ai-assessment");
      }
      if (authError) initialError = `Could not verify your session: ${authError.message}`;
      else if (user) {
        userId = user.id;
        const [subjectResult, topicResult, assessmentResult, questionResult, answerResult, settingsResult] = await Promise.all([
          readAllPages<Subject>(async (from, to) => {
            const { data, error } = await supabase.from("subjects").select("*").eq("user_id", user.id).order("name").range(from, to);
            return { data: data as Subject[] | null, error };
          }),
          readAllPages<Topic>(async (from, to) => {
            const { data, error } = await supabase.from("topics").select("*").eq("user_id", user.id).order("name").range(from, to);
            return { data: data as Topic[] | null, error };
          }),
          readAllPages<AIAssessment>(async (from, to) => {
            const { data, error } = await supabase
              .from("ai_assessments")
              .select("id,user_id,assessment_type,assessment_date,status,topic_ids,question_count,time_limit_minutes,score,percentage,started_at,completed_at,created_at")
              .eq("user_id", user.id)
              .order("created_at", { ascending: false })
              .range(from, to);
            return { data: data as AIAssessment[] | null, error };
          }),
          readAllPages<{ id: string; assessment_id: string; topic_id: string | null; subject_id: string | null }>(async (from, to) => {
            const { data, error } = await supabase
              .from("ai_assessment_questions")
              .select("id,assessment_id,topic_id,subject_id")
              .eq("user_id", user.id)
              .order("id")
              .range(from, to);
            return { data: data as { id: string; assessment_id: string; topic_id: string | null; subject_id: string | null }[] | null, error };
          }),
          readAllPages<{ question_id: string; is_correct: boolean }>(async (from, to) => {
            const { data, error } = await supabase
              .from("ai_assessment_answers")
              .select("question_id,is_correct")
              .eq("user_id", user.id)
              .order("question_id")
              .range(from, to);
            return { data: data as { question_id: string; is_correct: boolean }[] | null, error };
          }),
          supabase.from("user_settings").select("roadmap_start_date").eq("user_id", user.id).maybeSingle(),
        ]);
        const firstError = subjectResult.error || topicResult.error || assessmentResult.error ||
          questionResult.error || answerResult.error || settingsResult.error;
        if (firstError) initialError = `Could not load AI assessment data — ${formatSupabaseError(firstError)}`;
        else {
          subjects = subjectResult.data;
          topics = topicResult.data;
          assessments = assessmentResult.data;
          preparationStartDate = settingsResult.data?.roadmap_start_date ?? DEFAULT_ROADMAP_START_DATE;
          const answerByQuestion = new Map(answerResult.data.map((answer) => [answer.question_id, answer]));
          questionStats = questionResult.data.flatMap((question) => {
            const answer = answerByQuestion.get(question.id);
            return answer ? [{
              assessment_id: question.assessment_id,
              topic_id: question.topic_id,
              subject_id: question.subject_id,
              is_correct: answer.is_correct,
            }] : [];
          });
          today = getTodayString();
        }
      }
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Assessment"
        description="Generate focused quizzes from your completed topics, review performance, and identify what to revise next."
        badge={configured && userId ? "Cloud Synced" : undefined}
      />
      <AIAssessmentClient
        isConfigured={configured}
        userId={userId}
        subjects={subjects}
        topics={topics}
        initialAssessments={assessments}
        questionStats={questionStats}
        initialError={initialError}
        today={today}
        preparationStartDate={preparationStartDate}
      />
    </div>
  );
}
