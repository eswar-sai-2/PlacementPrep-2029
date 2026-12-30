import { NextResponse } from "next/server";
import { z } from "zod";
import { submitAssessmentSchema } from "@/lib/ai-assessment/schema";
import { createClient } from "@/lib/supabase/server";

export async function POST(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> }
) {
  const { assessmentId } = await context.params;
  if (!z.string().uuid().safeParse(assessmentId).success) {
    return NextResponse.json({ error: "Invalid assessment ID." }, { status: 400 });
  }
  const supabase = await createClient();
  if (!supabase) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to submit this assessment." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = submitAssessmentSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Answers are invalid or exceed the allowed limits." }, { status: 400 });

  const { data, error } = await supabase.rpc("submit_ai_assessment", {
    p_assessment_id: assessmentId,
    p_answers: parsed.data.answers,
  });
  if (error) {
    const status = error.message.includes("already submitted") || error.message.includes("unavailable") ? 409 : 400;
    return NextResponse.json({ error: status === 409 ? "This assessment has already been submitted or is no longer available." : "Could not submit the assessment. Check that every question has an answer, then try again." }, { status });
  }
  return NextResponse.json({ result: data });
}
