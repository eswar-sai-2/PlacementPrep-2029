import { NextResponse } from "next/server";
import {
  GeneratedQuestionValidationError,
  generateAssessmentSchema,
  parseGeneratedQuestionText,
  resolveQuestionTopicIds,
  toPublicQuestion,
  validateGeneratedQuestions,
  type GeneratedQuestion,
  type QuestionValidationIssue,
  type TrustedTopic,
} from "@/lib/ai-assessment/schema";
import {
  generateTextWithProviders,
  type ProviderEnvConfig,
} from "@/lib/ai-assessment/providers";
import { formatSupabaseError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import { readAllPages } from "@/lib/supabase/read-all-pages";
import { DEFAULT_ROADMAP_START_DATE } from "@/lib/constants/defaults";
import { getTodayString } from "@/lib/utils/dates";
import type { Subject, Topic } from "@/types/database";

export const runtime = "nodejs";
export const maxDuration = 60;

const GENERATION_BUDGET_MS = 45_000;
const REGENERATION_TIMEOUT_MS = 12_000;

function addDays(date: string, count: number) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + count));
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
}

function mondayOf(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));
  value.setUTCDate(value.getUTCDate() - ((value.getUTCDay() + 6) % 7));
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
}

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function firstValidationIssueMessage(issues: QuestionValidationIssue[]) {
  const issue = issues[0];
  if (!issue) return "The AI returned an invalid question set.";
  return issue.questionIndex === null
    ? `${issue.field}: ${issue.message}`
    : `Question ${issue.questionIndex + 1}, ${issue.field}: ${issue.message}`;
}

function getProviderEnv(): ProviderEnvConfig {
  return {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_MODEL: process.env.GEMINI_MODEL,
    GEMINI_FALLBACK_MODEL: process.env.GEMINI_FALLBACK_MODEL,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GROQ_MODEL: process.env.GROQ_MODEL,
  };
}

export async function POST(request: Request) {
  const supabase = await createClient();
  if (!supabase) return errorResponse("Supabase is not configured.", 503);
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return errorResponse("Sign in to generate an assessment.", 401);
  const { data: settings, error: settingsError } = await supabase
    .from("user_settings")
    .select("roadmap_start_date")
    .eq("user_id", user.id)
    .maybeSingle();
  if (settingsError) return errorResponse(`Could not load preparation settings — ${formatSupabaseError(settingsError)}`, 500);
  const preparationStartDate = settings?.roadmap_start_date ?? DEFAULT_ROADMAP_START_DATE;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return errorResponse("Request body must be valid JSON.", 400);
  }
  const parsed = generateAssessmentSchema.safeParse(rawBody);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path?.join(".") || "configuration";
    return errorResponse(
      `Assessment configuration is invalid (${field}: ${issue?.message ?? "invalid value"}).`,
      400
    );
  }
  const input = parsed.data;

  const today = getTodayString();

  const topicResult = await readAllPages<Topic>(async (from, to) => {
    const { data, error } = await supabase
      .from("topics")
      .select("id,user_id,subject_id,name,description,status,date_completed,difficulty,understanding_rating")
      .eq("user_id", user.id)
      .eq("status", "Completed")
      .order("date_completed", { ascending: false })
      .order("id")
      .range(from, to);
    return { data: data as Topic[] | null, error };
  });
  if (topicResult.error) return errorResponse(`Could not load completed topics — ${formatSupabaseError(topicResult.error)}`, 500);

  const allCompleted = topicResult.data;
  let eligible: Topic[];
  if (input.assessmentType === "daily") {
    eligible = allCompleted.filter((topic) => topic.date_completed === today);
  } else if (input.assessmentType === "weekly") {
    const monday = mondayOf(today);
    const start = today >= preparationStartDate && monday < preparationStartDate
      ? preparationStartDate
      : monday;
    const end = addDays(monday, 6);
    eligible = allCompleted.filter((topic) => Boolean(topic.date_completed && topic.date_completed >= start && topic.date_completed <= end));
  } else {
    if (!input.topicIds?.length) return errorResponse("Select at least one completed topic for a custom assessment.", 400);
    const requestedIds = new Set(input.topicIds);
    eligible = allCompleted.filter((topic) => requestedIds.has(topic.id));
    if (eligible.length !== requestedIds.size) {
      return errorResponse("Some selected topics are not completed or do not belong to your account.", 403);
    }
  }
  if (eligible.length === 0) {
    const message = input.assessmentType === "daily"
      ? "No topics were completed today, so there is nothing available for a daily assessment yet."
      : input.assessmentType === "weekly"
        ? "No topics completed during this Monday-to-Sunday period are available for an assessment."
        : "No selected completed topics are available.";
    return errorResponse(message, 422);
  }
  if (eligible.length > 100) {
    return errorResponse("More than 100 topics match this assessment. Select a smaller set using Custom Assessment.", 422);
  }

  const subjectIds = [...new Set(eligible.flatMap((topic) => topic.subject_id ? [topic.subject_id] : []))];
  const { data: subjectData, error: subjectError } = subjectIds.length
    ? await supabase.from("subjects").select("id,name").eq("user_id", user.id).in("id", subjectIds)
    : { data: [], error: null };
  if (subjectError) return errorResponse(`Could not load subject details — ${formatSupabaseError(subjectError)}`, 500);
  const subjects = new Map(((subjectData ?? []) as Pick<Subject, "id" | "name">[]).map((subject) => [subject.id, subject.name]));

  const questionCount = input.questionCount ?? (input.assessmentType === "weekly" ? 20 : 10);
  const selectedTypes = input.assessmentType === "custom"
    ? input.questionTypes ?? ["mcq", "conceptual", "practical"]
    : ["mcq", "conceptual", "practical"];
  const difficulties = input.assessmentType === "custom"
    ? input.difficulties ?? ["easy", "medium"]
    : input.assessmentType === "weekly" ? ["easy", "medium", "hard"] : ["easy", "medium"];
  const expectedTypes = input.assessmentType === "daily" && questionCount === 10
    ? { mcq: 6, conceptual: 2, practical: 2 }
    : undefined;
  const trustedTopics: TrustedTopic[] = eligible.map((topic, index) => ({
    ref: `T${index + 1}`,
    id: topic.id,
    name: topic.name,
    subjectId: topic.subject_id,
  }));
  const topicContext = eligible.map((topic, index) => ({
    topic_ref: `T${index + 1}`,
    subject: topic.subject_id ? subjects.get(topic.subject_id) ?? "Unassigned" : "Unassigned",
    topic: topic.name,
    description: topic.description,
    level: topic.difficulty,
    understanding_rating: topic.understanding_rating,
  }));

  const prompt = [
    "Create a multiple-choice and/or short-answer learning assessment from the supplied completed topics only.",
    `Return exactly ${questionCount} distinct questions as a JSON array, with no prose or markdown.`,
    `Allowed question types: ${selectedTypes.join(", ")}. Allowed difficulty levels: ${difficulties.join(", ")}.`,
    expectedTypes ? "For the daily default, return exactly 6 mcq, 2 conceptual, and 2 practical questions." : "Use a balanced mix of the allowed question types.",
    "Distribute questions across the supplied topics. For every item, include the exact topic_ref (for example \"T1\") and exact topic title from the source data. Do NOT invent UUIDs or database identifiers.",
    "MCQ items must have exactly four distinct options and correct_answer equal to one of those option values. Conceptual and practical items are open-answer questions and must use options: []. Coding items also use options: []. Every item must contain topic_ref, topic, question_text, question_type, explanation, difficulty, problem_statement, sample_input, sample_output, evaluation_criteria.",
    input.assessmentType === "weekly" ? "For weekly questions, vary difficulty using each topic's recorded level and understanding rating; weaker understanding should produce more easy/medium questions." : "",
    "For coding questions, provide non-empty problem_statement, sample_input, sample_output, and a clear evaluation_criteria rubric; correct_answer should summarize the expected approach, and do not claim code execution.",
    `Completed topic source data: ${JSON.stringify(topicContext)}`,
  ].join("\n");

  const providerEnv = getProviderEnv();
  const requestStartedAt = Date.now();
  const generationResult = await generateTextWithProviders({
    prompt,
    env: providerEnv,
    budgetMs: GENERATION_BUDGET_MS,
  });

  if (!generationResult.ok) {
    console.error("[ai-assessment] All configured AI providers failed", {
      httpStatus: generationResult.httpStatus,
      noProvidersConfigured: Boolean(generationResult.noProvidersConfigured),
      failures: generationResult.failures.map((f) => ({
        provider: f.provider,
        model: f.model,
        status: f.status,
        code: f.code,
        category: f.category,
      })),
    });
    return errorResponse(generationResult.error, generationResult.httpStatus);
  }

  if (generationResult.failuresBeforeSuccess.length > 0) {
    console.info("[ai-assessment] AI generation succeeded via fallback provider", {
      provider: generationResult.provider,
      model: generationResult.model,
      priorFailures: generationResult.failuresBeforeSuccess.map((f) => ({
        provider: f.provider,
        model: f.model,
        status: f.status,
        code: f.code,
        category: f.category,
      })),
    });
  }

  const allowedTopics = new Map(eligible.map((topic) => [topic.id, { subjectId: topic.subject_id }]));
  let validated: GeneratedQuestion[] | null = null;
  let currentText = generationResult.text;
  let activeProvider = generationResult.providerLabel;
  let activeTarget = { provider: generationResult.provider, model: generationResult.model };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const parsedQuestions = parseGeneratedQuestionText(currentText);
      const resolvedQuestions = resolveQuestionTopicIds(parsedQuestions, trustedTopics);
      validated = validateGeneratedQuestions(
        resolvedQuestions,
        questionCount,
        allowedTopics,
        expectedTypes,
        selectedTypes,
        difficulties
      );
      break;
    } catch (error) {
      const validationError = error instanceof GeneratedQuestionValidationError
        ? error
        : new GeneratedQuestionValidationError([{
          questionIndex: null,
          field: "response",
          code: "unexpected_validation_error",
          message: "The generated question response could not be validated.",
        }]);
      const issue = firstValidationIssueMessage(validationError.issues);
      console.error("[ai-assessment] Generated question validation failed", {
        provider: activeTarget.provider,
        model: activeTarget.model,
        generationAttempt: attempt + 1,
        failedFields: validationError.issues.slice(0, 10).map((item) => ({
          questionIndex: item.questionIndex === null ? null : item.questionIndex + 1,
          field: item.field,
          code: item.code,
        })),
      });

      if (attempt === 1) {
        return errorResponse(
          `${activeProvider} questions failed validation after one regeneration attempt. ${issue} No assessment was saved.`,
          502
        );
      }

      const remainingBudget = GENERATION_BUDGET_MS - (Date.now() - requestStartedAt);
      if (remainingBudget <= 0) {
        return errorResponse(
          `${activeProvider} generated invalid questions (${issue}), and no time remained for one regeneration attempt. No assessment was saved.`,
          504
        );
      }

      const issueList = validationError.issues.slice(0, 10).map((item) =>
        `${item.questionIndex === null ? "Question set" : `Question ${item.questionIndex + 1}`} field "${item.field}" (${item.code})`
      );
      const regenerationPrompt = [
        prompt,
        "Your previous response failed structural validation. Regenerate the entire question set once.",
        `Correct these fields: ${issueList.join("; ")}.`,
        "Return only the requested JSON array. Do not repeat questions. Do not omit, add, infer, or fabricate topics.",
        "For every MCQ, provide exactly four distinct non-empty options and a correct_answer that matches one supplied option. Conceptual, practical, and coding questions must have options: [].",
      ].join("\n");

      const retryResult = await generateTextWithProviders({
        prompt: regenerationPrompt,
        env: providerEnv,
        budgetMs: Math.min(REGENERATION_TIMEOUT_MS, remainingBudget),
        attemptTimeoutMs: Math.min(REGENERATION_TIMEOUT_MS, remainingBudget),
        onlyTarget: activeTarget,
      });

      if (!retryResult.ok) {
        return errorResponse(
          `Initial validation failed (${issue}); the one regeneration attempt failed (${retryResult.error}). No assessment was saved.`,
          retryResult.httpStatus
        );
      }
      currentText = retryResult.text;
      activeProvider = retryResult.providerLabel;
      activeTarget = { provider: retryResult.provider, model: retryResult.model };
    }
  }

  if (!validated) {
    return errorResponse("The AI provider did not return a valid question set. No assessment was saved.", 502);
  }

  const { data: assessment, error: assessmentError } = await supabase
    .from("ai_assessments")
    .insert({
      user_id: user.id,
      assessment_type: input.assessmentType,
      assessment_date: today,
      topic_ids: eligible.map((topic) => topic.id),
      question_count: questionCount,
      time_limit_minutes: input.timeLimitMinutes ?? null,
    })
    .select("id,assessment_type,assessment_date,status,topic_ids,question_count,time_limit_minutes,score,percentage,started_at,completed_at,created_at")
    .single();
  if (assessmentError || !assessment) return errorResponse(`Could not save this assessment — ${assessmentError ? formatSupabaseError(assessmentError) : "No assessment row was returned."}`, 500);

  const questionRows = validated.map((question, position) => {
    const topic = eligible.find((item) => item.id === question.topic_id);
    return {
      user_id: user.id,
      assessment_id: assessment.id,
      topic_id: topic?.id ?? null,
      subject_id: topic?.subject_id ?? null,
      question_text: question.question_text,
      question_type: question.question_type,
      options: question.options,
      correct_answer: question.correct_answer,
      explanation: question.explanation,
      difficulty: question.difficulty,
      problem_statement: question.problem_statement,
      sample_input: question.sample_input,
      sample_output: question.sample_output,
      evaluation_criteria: question.evaluation_criteria,
      position,
    };
  });
  const { data: insertedQuestions, error: questionError } = await supabase
    .from("ai_assessment_questions")
    .insert(questionRows)
    .select("id,assessment_id,topic_id,subject_id,question_text,question_type,options,difficulty,problem_statement,sample_input,sample_output,evaluation_criteria,position");
  if (questionError || !insertedQuestions) {
    await supabase.from("ai_assessments").delete().eq("id", assessment.id).eq("user_id", user.id);
    return errorResponse(`Could not save assessment questions — ${questionError ? formatSupabaseError(questionError) : "No question rows were returned."}`, 500);
  }

  return NextResponse.json({
    assessment,
    questions: insertedQuestions.map((row) => toPublicQuestion(row as Record<string, unknown>)),
    topics: eligible.map(({ id, name, subject_id }) => ({ id, name, subject_id, subject: subject_id ? subjects.get(subject_id) ?? "Unassigned" : "Unassigned" })),
  }, { status: 201 });
}

export async function DELETE() {
  const supabase = await createClient();
  if (!supabase) return errorResponse("Supabase is not configured.", 503);

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return errorResponse("Sign in to clear your assessment history.", 401);

  const { count, error } = await supabase
    .from("ai_assessments")
    .delete({ count: "exact" })
    .eq("user_id", user.id);
  if (error) {
    return errorResponse(`Could not clear assessment history — ${formatSupabaseError(error)}`, 500);
  }

  return NextResponse.json({ deleted: count ?? 0 });
}
