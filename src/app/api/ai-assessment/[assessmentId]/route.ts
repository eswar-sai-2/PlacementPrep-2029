import { NextResponse } from "next/server";
import { z } from "zod";
import { toPublicQuestion } from "@/lib/ai-assessment/schema";
import { formatSupabaseError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import type { AIAssessment } from "@/types/database";

const publicQuestionColumns = "id,assessment_id,topic_id,subject_id,question_text,question_type,options,difficulty,problem_statement,sample_input,sample_output,evaluation_criteria,position";

export async function GET(
  _request: Request,
  context: { params: Promise<{ assessmentId: string }> }
) {
  const { assessmentId } = await context.params;
  if (!z.string().uuid().safeParse(assessmentId).success) return NextResponse.json({ error: "Invalid assessment ID." }, { status: 400 });
  const supabase = await createClient();
  if (!supabase) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to open this assessment." }, { status: 401 });

  const { data: assessment, error: assessmentError } = await supabase
    .from("ai_assessments")
    .select("id,assessment_type,assessment_date,status,topic_ids,question_count,time_limit_minutes,score,percentage,started_at,completed_at,created_at")
    .eq("id", assessmentId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (assessmentError) return NextResponse.json({ error: `Could not load assessment — ${formatSupabaseError(assessmentError)}` }, { status: 500 });
  if (!assessment) return NextResponse.json({ error: "Assessment not found." }, { status: 404 });

  if (assessment.status === "completed") {
    const { data: review, error: reviewError } = await supabase.rpc("review_ai_assessment", { p_assessment_id: assessmentId });
    if (reviewError) return NextResponse.json({ error: `Could not load assessment review — ${formatSupabaseError(reviewError)}` }, { status: 500 });
    return NextResponse.json({ review });
  }

  const { data: questions, error: questionError } = await supabase
    .from("ai_assessment_questions")
    .select(publicQuestionColumns)
    .eq("assessment_id", assessmentId)
    .eq("user_id", user.id)
    .order("position");
  if (questionError) return NextResponse.json({ error: `Could not load questions — ${formatSupabaseError(questionError)}` }, { status: 500 });
  return NextResponse.json({
    assessment: assessment as AIAssessment,
    questions: (questions ?? []).map((row) => toPublicQuestion(row as Record<string, unknown>)),
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ assessmentId: string }> }
) {
  const { assessmentId } = await context.params;
  if (!z.string().uuid().safeParse(assessmentId).success) {
    return NextResponse.json({ error: "Invalid assessment ID." }, { status: 400 });
  }
  const supabase = await createClient();
  if (!supabase) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to delete this assessment." }, { status: 401 });

  const { data, error } = await supabase
    .from("ai_assessments")
    .delete()
    .eq("id", assessmentId)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();
  if (error) {
    return NextResponse.json(
      { error: `Could not delete assessment — ${formatSupabaseError(error)}` },
      { status: 500 }
    );
  }
  if (!data) return NextResponse.json({ error: "Assessment not found or unavailable." }, { status: 404 });

  return NextResponse.json({ deleted: true, id: data.id });
}
