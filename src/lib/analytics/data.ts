import type { SupabaseClient } from "@supabase/supabase-js";
import { readAllPages } from "@/lib/supabase/read-all-pages";
import { DEFAULT_ROADMAP_START_DATE } from "@/lib/constants/defaults";
import { classifyRescheduledTasks } from "@/lib/tasks/reschedule-classification";
import type {
  AIAssessment,
  AIAssessmentQuestionStat,
  Revision,
  StudySession,
  Subject,
  Task,
  TestResult,
  Topic,
} from "@/types/database";

export type AnalyticsTask = Pick<Task, "id" | "subject_id" | "scheduled_date" | "original_scheduled_date" | "status" | "actual_duration_minutes" | "completed_at" | "reschedule_count">;
export type AnalyticsSession = Pick<StudySession, "session_date" | "duration_minutes" | "subject_id">;
export type AnalyticsTest = Pick<TestResult, "id" | "test_name" | "test_date" | "subject_id" | "test_type" | "percentage">;
export type AnalyticsRevision = Pick<Revision, "scheduled_date" | "completed_date" | "status" | "subject_id">;
export type AnalyticsTopic = Pick<Topic, "id" | "created_at" | "updated_at" | "date_started" | "date_completed" | "name" | "status" | "subject_id">;
export type AnalyticsSubject = Pick<Subject, "id" | "name">;
export type AnalyticsAssessment = Pick<AIAssessment, "id" | "status" | "assessment_date" | "percentage">;

export interface AnalyticsData {
  tasks: AnalyticsTask[];
  sessions: AnalyticsSession[];
  tests: AnalyticsTest[];
  revisions: AnalyticsRevision[];
  topics: AnalyticsTopic[];
  subjects: AnalyticsSubject[];
  hasStudySessions: boolean;
  aiAssessments: AnalyticsAssessment[];
  aiQuestionStats: AIAssessmentQuestionStat[];
  rescheduleHistoryWarning: string | null;
}

export interface AnalyticsDateRange {
  start: string;
  end: string;
}

export interface AnalyticsLoadResult {
  data: AnalyticsData;
  error: { message: string } | null;
  aiError: { message: string } | null;
}

const emptyAnalyticsData: AnalyticsData = {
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

export async function loadAnalyticsData(
  supabase: SupabaseClient,
  userId: string,
  range: AnalyticsDateRange | null,
  preparationStartDate = DEFAULT_ROADMAP_START_DATE
): Promise<AnalyticsLoadResult> {
  const start = range && range.start > preparationStartDate
    ? range.start
    : preparationStartDate;
  const end = range?.end ?? null;
  if (end && end < start) {
    return { data: emptyAnalyticsData, error: null, aiError: null };
  }
  const [
    taskResult,
    sessionResult,
    testResult,
    revisionResult,
    topicResult,
    subjectResult,
    assessmentResult,
    sessionCountResult,
  ] = await Promise.all([
    readAllPages<AnalyticsTask>(async (from, to) => {
      let query = supabase
        .from("tasks")
        .select("id,subject_id,scheduled_date,original_scheduled_date,status,actual_duration_minutes,completed_at,reschedule_count")
        .eq("user_id", userId);
      query = query.gte("scheduled_date", start);
      if (end) query = query.lte("scheduled_date", end);
      const { data, error } = await query.order("scheduled_date").order("id").range(from, to);
      return { data: data as AnalyticsTask[] | null, error };
    }),
    readAllPages<AnalyticsSession>(async (from, to) => {
      let query = supabase
        .from("study_sessions")
        .select("session_date,duration_minutes,subject_id")
        .eq("user_id", userId);
      query = query.gte("session_date", start);
      if (end) query = query.lte("session_date", end);
      const { data, error } = await query.order("session_date").range(from, to);
      return { data: data as AnalyticsSession[] | null, error };
    }),
    readAllPages<AnalyticsTest>(async (from, to) => {
      let query = supabase
        .from("test_results")
        .select("id,test_name,test_date,subject_id,test_type,percentage")
        .eq("user_id", userId);
      query = query.gte("test_date", start);
      if (end) query = query.lte("test_date", end);
      const { data, error } = await query.order("test_date", { ascending: false }).order("id").range(from, to);
      return { data: data as AnalyticsTest[] | null, error };
    }),
    readAllPages<AnalyticsRevision>(async (from, to) => {
      let query = supabase
        .from("revisions")
        .select("scheduled_date,completed_date,status,subject_id")
        .eq("user_id", userId);
      const endClause = end ? `,${"completed_date"}.lte.${end}` : "";
      const scheduleEndClause = end ? `,${"scheduled_date"}.lte.${end}` : "";
      query = query.or(
        `and(status.eq.Completed,completed_date.gte.${start}${endClause}),and(status.eq.Completed,completed_date.is.null,scheduled_date.gte.${start}${scheduleEndClause}),and(status.neq.Completed,scheduled_date.gte.${start}${scheduleEndClause})`
      );
      const { data, error } = await query.order("scheduled_date").range(from, to);
      return { data: data as AnalyticsRevision[] | null, error };
    }),
    readAllPages<AnalyticsTopic>(async (from, to) => {
      const query = supabase
        .from("topics")
        .select("id,created_at,updated_at,date_started,date_completed,name,status,subject_id")
        .eq("user_id", userId);
      const { data, error } = await query.order("created_at").order("id").range(from, to);
      return { data: data as AnalyticsTopic[] | null, error };
    }),
    readAllPages<AnalyticsSubject>(async (from, to) => {
      const { data, error } = await supabase
        .from("subjects")
        .select("id,name")
        .eq("user_id", userId)
        .order("name")
        .range(from, to);
      return { data: data as AnalyticsSubject[] | null, error };
    }),
    readAllPages<AnalyticsAssessment>(async (from, to) => {
      let query = supabase
        .from("ai_assessments")
        .select("id,status,assessment_date,percentage")
        .eq("user_id", userId);
      query = query.gte("assessment_date", start);
      if (end) query = query.lte("assessment_date", end);
      const { data, error } = await query.order("assessment_date", { ascending: false }).order("id").range(from, to);
      return { data: data as AnalyticsAssessment[] | null, error };
    }),
    supabase
      .from("study_sessions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("session_date", start)
      .lte("session_date", end ?? "9999-12-31"),
  ]);

  const coreError =
    taskResult.error ||
    sessionResult.error ||
    testResult.error ||
    revisionResult.error ||
    topicResult.error ||
    subjectResult.error ||
    sessionCountResult.error;
  if (coreError) {
    return { data: emptyAnalyticsData, error: coreError, aiError: assessmentResult.error };
  }

  const classification = await classifyRescheduledTasks(
    supabase,
    userId,
    taskResult.data.map(({ id, reschedule_count, scheduled_date, original_scheduled_date }) => ({
      id,
      reschedule_count,
      scheduled_date,
      original_scheduled_date,
    })),
    preparationStartDate
  );
  const excludedTaskIds = new Set([
    ...classification.preStartTaskIds,
    ...classification.unclassifiedTaskIds,
  ]);
  const data: AnalyticsData = {
    tasks: taskResult.data.filter((task) => !excludedTaskIds.has(task.id)),
    sessions: sessionResult.data,
    tests: testResult.data,
    revisions: revisionResult.data,
    topics: topicResult.data,
    subjects: subjectResult.data,
    hasStudySessions: (sessionCountResult.count ?? 0) > 0,
    aiAssessments: assessmentResult.data,
    aiQuestionStats: [],
    rescheduleHistoryWarning: classification.error
      ? `Reschedule history could not be loaded. Affected tasks remain preserved but are excluded from official statistics.`
      : classification.unclassifiedTaskIds.size > 0
        ? `${classification.unclassifiedTaskIds.size} rescheduled task(s) have no matching history row. They remain preserved but are excluded from official statistics.`
        : classification.preStartTaskIds.size > 0
          ? `${classification.preStartTaskIds.size} task(s) rescheduled before ${preparationStartDate} are preserved but excluded from official statistics.`
          : null,
  };

  if (assessmentResult.error) {
    return { data, error: null, aiError: assessmentResult.error };
  }

  const assessmentIds = assessmentResult.data.map((assessment) => assessment.id);
  if (assessmentIds.length === 0) return { data, error: null, aiError: null };

  const [questionResult, answerResult] = await Promise.all([
    readAllPages<{ id: string; assessment_id: string; topic_id: string | null; subject_id: string | null }>(async (from, to) => {
      const { data: rows, error } = await supabase
        .from("ai_assessment_questions")
        .select("id,assessment_id,topic_id,subject_id")
        .eq("user_id", userId)
        .in("assessment_id", assessmentIds)
        .order("id")
        .range(from, to);
      return { data: rows, error };
    }),
    readAllPages<{ question_id: string; is_correct: boolean }>(async (from, to) => {
      const { data: rows, error } = await supabase
        .from("ai_assessment_answers")
        .select("question_id,is_correct")
        .eq("user_id", userId)
        .in("assessment_id", assessmentIds)
        .order("question_id")
        .range(from, to);
      return { data: rows, error };
    }),
  ]);

  const aiError = questionResult.error || answerResult.error;
  if (aiError) return { data, error: null, aiError };

  const answerByQuestion = new Map(answerResult.data.map((answer) => [answer.question_id, answer]));
  data.aiQuestionStats = questionResult.data.flatMap((question) => {
    const answer = answerByQuestion.get(question.id);
    return answer ? [{
      assessment_id: question.assessment_id,
      topic_id: question.topic_id,
      subject_id: question.subject_id,
      is_correct: answer.is_correct,
    }] : [];
  });
  return { data, error: null, aiError: null };
}
