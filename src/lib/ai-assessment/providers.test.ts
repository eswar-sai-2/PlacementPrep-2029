import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildProviderPlan,
  generateTextWithProviders,
  sanitizeSecretMessage,
  type ProviderEnvConfig,
} from "./providers";
import {
  generateAssessmentSchema,
  parseGeneratedQuestionText,
  resolveQuestionTopicIds,
  validateGeneratedQuestions,
  type GeneratedQuestion,
  type TrustedTopic,
} from "./schema";

const TOPIC_ID_1 = "11111111-1111-4111-8111-111111111111";
const TOPIC_ID_2 = "22222222-2222-4222-8222-222222222222";
const OTHER_TOPIC_ID = "99999999-9999-4999-8999-999999999999";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function geminiSuccessResponse(questions: unknown): Response {
  return jsonResponse({
    candidates: [
      {
        content: {
          parts: [{ text: JSON.stringify(questions) }],
        },
      },
    ],
  });
}

function openAISuccessResponse(questions: unknown): Response {
  return jsonResponse({
    choices: [
      {
        message: {
          content: JSON.stringify(questions),
        },
      },
    ],
  });
}

function sampleQuestion(overrides?: Partial<GeneratedQuestion>): GeneratedQuestion {
  return {
    topic_id: TOPIC_ID_1,
    question_text: "Which Python data structure maintains insertion order and allows duplicate items?",
    question_type: "mcq",
    options: ["list", "set", "dict keys", "frozenset"],
    correct_answer: "list",
    explanation: "Lists are ordered, mutable sequences that allow duplicate elements.",
    difficulty: "easy",
    problem_statement: "",
    sample_input: "",
    sample_output: "",
    evaluation_criteria: "",
    ...overrides,
  };
}

const fullEnv: ProviderEnvConfig = {
  GEMINI_API_KEY: "AIzaFakeGeminiKey12345678901234567890",
  GEMINI_MODEL: "gemini-3.8-flash",
  GEMINI_FALLBACK_MODEL: "gemini-3.5-flash-lite",
  GROQ_API_KEY: "gsk_FakeGroqKey1234567890123456",
  GROQ_MODEL: "openai/gpt-oss-120b",
};

const noSleep = async () => {};

describe("AI provider fallback system", () => {
  it("succeeds on primary Gemini model without calling fallbacks", async () => {
    const called: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      called.push(String(input));
      return geminiSuccessResponse([sampleQuestion()]);
    };

    const result = await generateTextWithProviders({
      prompt: "test prompt",
      env: fullEnv,
      fetchFn,
      sleepFn: noSleep,
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.provider, "gemini");
    assert.equal(result.model, "gemini-3.8-flash");
    assert.equal(called.length, 1);
  });

  it("handles Gemini invalid API key (401) cleanly", async () => {
    const fetchFn: typeof fetch = async () =>
      jsonResponse({ error: { status: "UNAUTHENTICATED", message: "API key invalid" } }, 401);

    const result = await generateTextWithProviders({
      prompt: "test",
      env: { GEMINI_API_KEY: fullEnv.GEMINI_API_KEY, GEMINI_MODEL: "gemini-3.8-flash", GEMINI_FALLBACK_MODEL: "gemini-3.8-flash" },
      fetchFn,
      sleepFn: noSleep,
    });

    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.httpStatus, 502);
    assert.equal(result.failures[0].category, "invalid_api_key");
  });

  it("handles Gemini 400, 403, 429, and 503 error responses accurately", async () => {
    const cases: Array<[number, string, string]> = [
      [400, "INVALID_ARGUMENT", "bad_request"],
      [403, "PERMISSION_DENIED", "access_denied"],
      [429, "RESOURCE_EXHAUSTED", "quota_exhausted"],
      [503, "UNAVAILABLE", "temporarily_unavailable"],
    ];

    for (const [status, code, expectedCategory] of cases) {
      const fetchFn: typeof fetch = async () =>
        jsonResponse({ error: { status: code, message: `error ${status}` } }, status);

      const result = await generateTextWithProviders({
        prompt: "test",
        env: { GEMINI_API_KEY: fullEnv.GEMINI_API_KEY, GEMINI_MODEL: "gemini-3.8-flash", GEMINI_FALLBACK_MODEL: "gemini-3.8-flash" },
        fetchFn,
        sleepFn: noSleep,
      });

      assert.equal(result.ok, false);
      if (result.ok) continue;
      assert.equal(result.failures[0].category, expectedCategory);
    }
  });

  it("handles Gemini timeout and malformed JSON gracefully", async () => {
    const timeoutFetch: typeof fetch = async () => {
      const err = new Error("Request timed out");
      err.name = "TimeoutError";
      throw err;
    };
    const timeoutResult = await generateTextWithProviders({
      prompt: "test",
      env: { GEMINI_API_KEY: fullEnv.GEMINI_API_KEY, GEMINI_MODEL: "gemini-3.8-flash", GEMINI_FALLBACK_MODEL: "gemini-3.8-flash" },
      fetchFn: timeoutFetch,
      sleepFn: noSleep,
    });
    assert.equal(timeoutResult.ok, false);
    if (!timeoutResult.ok) assert.equal(timeoutResult.failures[0].category, "timeout");

    const badJsonFetch: typeof fetch = async () =>
      new Response("not-json", { status: 200, headers: { "Content-Type": "text/plain" } });
    const badJsonResult = await generateTextWithProviders({
      prompt: "test",
      env: { GEMINI_API_KEY: fullEnv.GEMINI_API_KEY, GEMINI_MODEL: "gemini-3.8-flash", GEMINI_FALLBACK_MODEL: "gemini-3.8-flash" },
      fetchFn: badJsonFetch,
      sleepFn: noSleep,
    });
    assert.equal(badJsonResult.ok, false);
    if (!badJsonResult.ok) assert.equal(badJsonResult.failures[0].category, "invalid_response");
  });

  it("falls back to Gemini fallback model after bounded primary 503 retries", async () => {
    const calls: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("gemini-3.8-flash")) {
        return jsonResponse({ error: { status: "UNAVAILABLE", message: "overloaded" } }, 503);
      }
      return geminiSuccessResponse([sampleQuestion()]);
    };

    const result = await generateTextWithProviders({
      prompt: "test",
      env: {
        GEMINI_API_KEY: fullEnv.GEMINI_API_KEY,
        GEMINI_MODEL: "gemini-3.8-flash",
        GEMINI_FALLBACK_MODEL: "gemini-3.5-flash-lite",
      },
      fetchFn,
      sleepFn: noSleep,
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.provider, "gemini");
    assert.equal(result.model, "gemini-3.5-flash-lite");
    // 1 initial + 1 retry on primary + 1 attempt on fallback = 3 calls (no infinite retries)
    assert.equal(calls.length, 3);
  });

  it("falls back from Gemini failure (both models 503) to Groq", async () => {
    const calls: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("generativelanguage.googleapis.com")) {
        return jsonResponse({ error: { status: "UNAVAILABLE", message: "down" } }, 503);
      }
      return openAISuccessResponse([sampleQuestion()]);
    };

    const result = await generateTextWithProviders({
      prompt: "test",
      env: fullEnv,
      fetchFn,
      sleepFn: noSleep,
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.provider, "groq");
    assert.equal(result.model, "openai/gpt-oss-120b");
    assert.equal(result.failuresBeforeSuccess.length, 2);
  });

  it("returns clear failure when all configured providers fail", async () => {
    const fetchFn: typeof fetch = async () =>
      jsonResponse({ error: { status: "UNAVAILABLE", message: "service down" } }, 503);

    const result = await generateTextWithProviders({
      prompt: "test",
      env: fullEnv,
      fetchFn,
      sleepFn: noSleep,
    });

    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.httpStatus, 503);
    assert.match(result.error, /Gemini.*Groq/);
  });

  it("handles missing all API keys without making network calls", async () => {
    let called = false;
    const fetchFn: typeof fetch = async () => {
      called = true;
      return jsonResponse({});
    };

    const result = await generateTextWithProviders({
      prompt: "test",
      env: {},
      fetchFn,
      sleepFn: noSleep,
    });

    assert.equal(called, false);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.noProvidersConfigured, true);
    assert.equal(result.httpStatus, 503);
  });

  it("skips Groq cleanly when GROQ_API_KEY is not configured", () => {
    const plan = buildProviderPlan({
      GEMINI_API_KEY: fullEnv.GEMINI_API_KEY,
      GEMINI_MODEL: "gemini-3.8-flash",
      GEMINI_FALLBACK_MODEL: "gemini-3.5-flash-lite",
    });
    assert.equal(plan.targets.length, 2);
    assert.equal(plan.targets.every((t) => t.provider === "gemini"), true);
    assert.equal(plan.configWarnings.length, 0);
  });

  it("redacts API keys and bearer tokens from error messages", () => {
    const leaked = `Failed with ${fullEnv.GEMINI_API_KEY} and Bearer gsk_secret1234567890123`;
    const sanitized = sanitizeSecretMessage(leaked, [fullEnv.GEMINI_API_KEY!]);
    assert.equal(sanitized.includes(fullEnv.GEMINI_API_KEY!), false);
    assert.equal(sanitized.includes("gsk_secret"), false);
    assert.match(sanitized, /\[REDACTED\]/);
  });
});

describe("Question validation & duplicate detection", () => {
  const allowedTopics = new Map([
    [TOPIC_ID_1, { subjectId: "sub-1" }],
    [TOPIC_ID_2, { subjectId: "sub-2" }],
  ]);

  it("validates MCQ, conceptual, practical, and coding questions across easy/medium/hard", () => {
    const items = [
      sampleQuestion({ question_type: "mcq", difficulty: "easy" }),
      sampleQuestion({
        topic_id: TOPIC_ID_2,
        question_text: "Explain the difference between a tuple and a list in Python.",
        question_type: "conceptual",
        options: [],
        correct_answer: "Lists are mutable while tuples are immutable.",
        difficulty: "medium",
      }),
      sampleQuestion({
        topic_id: TOPIC_ID_1,
        question_text: "How would you remove duplicate values while keeping original order?",
        question_type: "practical",
        options: [],
        correct_answer: "Track seen values in a set while appending new items to a result list.",
        difficulty: "hard",
      }),
      sampleQuestion({
        topic_id: TOPIC_ID_2,
        question_text: "Write a function to return the maximum element in a list.",
        question_type: "coding",
        options: [],
        correct_answer: "Iterate through the list tracking the largest value seen so far.",
        difficulty: "easy",
        problem_statement: "Given a non-empty list of integers, return its maximum value.",
        sample_input: "[3, 1, 9, 4]",
        sample_output: "9",
        evaluation_criteria: "Correctly handles negatives and returns O(n) solution.",
      }),
    ];

    const parsed = parseGeneratedQuestionText(JSON.stringify(items));
    const validated = validateGeneratedQuestions(
      parsed,
      4,
      allowedTopics,
      undefined,
      ["mcq", "conceptual", "practical", "coding"],
      ["easy", "medium", "hard"]
    );
    assert.equal(validated.length, 4);
  });

  it("rejects duplicate question text within the same assessment", () => {
    const items = [
      sampleQuestion(),
      sampleQuestion({ question_text: "  which python data structure maintains insertion order and allows duplicate items? " }),
    ];
    assert.throws(
      () => validateGeneratedQuestions(items, 2, allowedTopics, undefined, ["mcq"], ["easy"]),
      /duplicates another question/i
    );
  });

  it("rejects questions referencing topics outside the allowed completed topics", () => {
    assert.throws(
      () =>
        validateGeneratedQuestions(
          [sampleQuestion({ topic_id: OTHER_TOPIC_ID })],
          1,
          allowedTopics,
          undefined,
          ["mcq"],
          ["easy"]
        ),
      /outside the completed-topic selection/i
    );
  });

  it("rejects MCQ whose correct_answer is not among its four options", () => {
    assert.throws(
      () =>
        validateGeneratedQuestions(
          [sampleQuestion({ correct_answer: "tuple" })],
          1,
          allowedTopics,
          undefined,
          ["mcq"],
          ["easy"]
        ),
      /does not match any option/i
    );
  });

  it("rejects incomplete coding questions missing problem statement or sample I/O", () => {
    assert.throws(
      () =>
        validateGeneratedQuestions(
          [
            sampleQuestion({
              question_type: "coding",
              options: [],
              problem_statement: "",
              sample_input: "",
              sample_output: "",
              evaluation_criteria: "",
            }),
          ],
          1,
          allowedTopics,
          undefined,
          ["coding"],
          ["easy"]
        ),
      /evaluation rubric|problem statement/i
    );
  });
});

describe("Server-owned topic ID assignment (resolveQuestionTopicIds)", () => {
  const trustedTopics: TrustedTopic[] = [
    { ref: "T1", id: TOPIC_ID_1, name: "Introduction to arrays and lists", subjectId: "sub-dsa" },
    { ref: "T2", id: TOPIC_ID_2, name: "Functions revision", subjectId: "sub-python" },
  ];
  const allowedTopics = new Map(trustedTopics.map((t) => [t.id, { subjectId: t.subjectId }]));

  function questionWithoutTopicId(overrides?: Record<string, unknown>) {
    const { topic_id: _unused, ...rest } = sampleQuestion();
    void _unused;
    return { ...rest, ...overrides };
  }

  it("assigns the real UUID when AI returns a topic title instead of UUID", () => {
    const raw = [
      questionWithoutTopicId({ topic_id: "Introduction to arrays and lists" }),
    ];
    const resolved = resolveQuestionTopicIds(raw, trustedTopics);
    const validated = validateGeneratedQuestions(resolved, 1, allowedTopics, undefined, ["mcq"], ["easy"]);
    assert.equal(validated[0].topic_id, TOPIC_ID_1);
  });

  it("assigns the real UUID when AI returns topic_ref and/or topic title", () => {
    const raw = [
      questionWithoutTopicId({ topic_ref: "T1", topic: "Introduction to arrays and lists" }),
      questionWithoutTopicId({
        topic_ref: "T2",
        topic: "Functions revision",
        question_text: "What keyword defines a reusable function in Python?",
        options: ["def", "func", "function", "lambda"],
        correct_answer: "def",
      }),
    ];
    const resolved = resolveQuestionTopicIds(raw, trustedTopics);
    const validated = validateGeneratedQuestions(resolved, 2, allowedTopics, undefined, ["mcq"], ["easy"]);
    assert.equal(validated[0].topic_id, TOPIC_ID_1);
    assert.equal(validated[1].topic_id, TOPIC_ID_2);
  });

  it("rejects a subject name returned instead of a topic title or UUID", () => {
    const raw = [questionWithoutTopicId({ topic_id: "DSA" })];
    assert.throws(
      () => resolveQuestionTopicIds(raw, trustedTopics),
      /not in the selected completed topics/i
    );
  });

  it("rejects an invented or unknown UUID", () => {
    const raw = [questionWithoutTopicId({ topic_id: OTHER_TOPIC_ID })];
    assert.throws(
      () => resolveQuestionTopicIds(raw, trustedTopics),
      /not in the selected completed topics/i
    );
  });

  it("assigns the single topic UUID when omitted on a single-topic assessment, but rejects when multiple topics are selected", () => {
    const singleResolved = resolveQuestionTopicIds([questionWithoutTopicId()], [trustedTopics[0]]);
    const validated = validateGeneratedQuestions(
      singleResolved,
      1,
      new Map([[TOPIC_ID_1, { subjectId: "sub-dsa" }]]),
      undefined,
      ["mcq"],
      ["easy"]
    );
    assert.equal(validated[0].topic_id, TOPIC_ID_1);

    assert.throws(
      () => resolveQuestionTopicIds([questionWithoutTopicId()], trustedTopics),
      /missing a topic_ref or topic title/i
    );
  });

  it("rejects ambiguous duplicate topic titles when no unique topic_ref is provided", () => {
    const duplicateNameTopics: TrustedTopic[] = [
      { ref: "T1", id: TOPIC_ID_1, name: "Revision", subjectId: "sub-dsa" },
      { ref: "T2", id: TOPIC_ID_2, name: "Revision", subjectId: "sub-python" },
    ];
    const raw = [questionWithoutTopicId({ topic: "Revision" })];
    assert.throws(
      () => resolveQuestionTopicIds(raw, duplicateNameTopics),
      /matches multiple selected topics/i
    );
  });

  it("rejects conflicting topic_ref and topic title pointing to different selected topics", () => {
    const raw = [questionWithoutTopicId({ topic_ref: "T1", topic: "Functions revision" })];
    assert.throws(
      () => resolveQuestionTopicIds(raw, trustedTopics),
      /refer to different topics/i
    );
  });

  it("rejects unselected or incomplete topic titles", () => {
    const raw = [questionWithoutTopicId({ topic: "Graph traversal (uncompleted)" })];
    assert.throws(
      () => resolveQuestionTopicIds(raw, trustedTopics),
      /does not match any selected completed topic/i
    );
  });

  it("applies identical topic mapping logic to both Gemini and Groq responses", async () => {
    const payload = [
      questionWithoutTopicId({ topic_ref: "T2", topic: "Functions revision" }),
    ];

    const geminiResult = await generateTextWithProviders({
      prompt: "test",
      env: { GEMINI_API_KEY: fullEnv.GEMINI_API_KEY, GEMINI_MODEL: "gemini-3.8-flash", GEMINI_FALLBACK_MODEL: "gemini-3.8-flash" },
      fetchFn: async () => geminiSuccessResponse(payload),
      sleepFn: noSleep,
    });
    const groqResult = await generateTextWithProviders({
      prompt: "test",
      env: { GROQ_API_KEY: fullEnv.GROQ_API_KEY, GROQ_MODEL: "openai/gpt-oss-120b" },
      fetchFn: async () => openAISuccessResponse(payload),
      sleepFn: noSleep,
    });

    assert.equal(geminiResult.ok, true);
    assert.equal(groqResult.ok, true);
    if (!geminiResult.ok || !groqResult.ok) return;

    const fromGemini = validateGeneratedQuestions(
      resolveQuestionTopicIds(parseGeneratedQuestionText(geminiResult.text), trustedTopics),
      1,
      allowedTopics,
      undefined,
      ["mcq"],
      ["easy"]
    );
    const fromGroq = validateGeneratedQuestions(
      resolveQuestionTopicIds(parseGeneratedQuestionText(groqResult.text), trustedTopics),
      1,
      allowedTopics,
      undefined,
      ["mcq"],
      ["easy"]
    );

    assert.equal(fromGemini[0].topic_id, TOPIC_ID_2);
    assert.equal(fromGroq[0].topic_id, TOPIC_ID_2);
  });
});

describe("Assessment configuration validation (generateAssessmentSchema)", () => {
  // Deterministic md5(...)::uuid style IDs from migration 003 (non-v4 version/variant nibbles)
  const MD5_TOPIC_ID = "d41d8cd9-8f00-0204-e980-0998ecf8427e";
  const MD5_TOPIC_ID_2 = "a1b2c3d4-e5f6-0a1b-c2d3-e4f5a6b7c8d9";

  it("accepts valid Daily, Weekly, and Custom assessment configurations (including md5::uuid topic IDs)", () => {
    assert.equal(
      generateAssessmentSchema.safeParse({
        assessmentType: "daily",
        topicIds: undefined,
        questionCount: 10,
        questionTypes: ["mcq", "conceptual", "practical"],
        difficulties: ["easy", "medium"],
        timeLimitMinutes: null,
      }).success,
      true
    );

    assert.equal(
      generateAssessmentSchema.safeParse({
        assessmentType: "weekly",
        questionCount: 20,
        questionTypes: ["mcq", "conceptual", "practical"],
        difficulties: ["easy", "medium", "hard"],
        timeLimitMinutes: 20,
      }).success,
      true
    );

    assert.equal(
      generateAssessmentSchema.safeParse({
        assessmentType: "custom",
        topicIds: [MD5_TOPIC_ID, MD5_TOPIC_ID_2, TOPIC_ID_1],
        questionCount: 12,
        questionTypes: ["mcq", "coding"],
        difficulties: ["medium", "hard"],
        timeLimitMinutes: null,
      }).success,
      true
    );
  });

  it("accepts server-resolved md5::uuid topic IDs inside validateGeneratedQuestions", () => {
    const trusted: TrustedTopic[] = [
      { ref: "T1", id: MD5_TOPIC_ID, name: "Arrays and lists", subjectId: "sub-dsa" },
    ];
    const allowed = new Map([[MD5_TOPIC_ID, { subjectId: "sub-dsa" }]]);
    const raw = [{ ...sampleQuestion(), topic_ref: "T1", topic: "Arrays and lists", topic_id: undefined }];
    const resolved = resolveQuestionTopicIds(raw, trusted);
    const validated = validateGeneratedQuestions(resolved, 1, allowed, undefined, ["mcq"], ["easy"]);
    assert.equal(validated[0].topic_id, MD5_TOPIC_ID);
  });

  it("rejects invalid question counts, difficulties, question types, assessment types, and malformed topic IDs", () => {
    assert.equal(
      generateAssessmentSchema.safeParse({ assessmentType: "custom", questionCount: 0, topicIds: [MD5_TOPIC_ID] }).success,
      false
    );
    assert.equal(
      generateAssessmentSchema.safeParse({ assessmentType: "custom", questionCount: 51, topicIds: [MD5_TOPIC_ID] }).success,
      false
    );
    assert.equal(
      generateAssessmentSchema.safeParse({ assessmentType: "custom", questionCount: 2.5, topicIds: [MD5_TOPIC_ID] }).success,
      false
    );
    assert.equal(
      generateAssessmentSchema.safeParse({ assessmentType: "custom", difficulties: ["impossible"], topicIds: [MD5_TOPIC_ID] }).success,
      false
    );
    assert.equal(
      generateAssessmentSchema.safeParse({ assessmentType: "custom", difficulties: [], topicIds: [MD5_TOPIC_ID] }).success,
      false
    );
    assert.equal(
      generateAssessmentSchema.safeParse({ assessmentType: "custom", questionTypes: ["essay"], topicIds: [MD5_TOPIC_ID] }).success,
      false
    );
    assert.equal(
      generateAssessmentSchema.safeParse({ assessmentType: "custom", questionTypes: [], topicIds: [MD5_TOPIC_ID] }).success,
      false
    );
    assert.equal(
      generateAssessmentSchema.safeParse({ assessmentType: "monthly" }).success,
      false
    );
    assert.equal(
      generateAssessmentSchema.safeParse({ assessmentType: "custom", topicIds: ["not-a-uuid"] }).success,
      false
    );
    assert.equal(
      generateAssessmentSchema.safeParse({ assessmentType: "custom", topicIds: ["Arrays and lists"] }).success,
      false
    );
  });

  it("allows omitted optional fields for Daily/Weekly defaults (questionCount, questionTypes, difficulties)", () => {
    assert.equal(
      generateAssessmentSchema.safeParse({ assessmentType: "daily" }).success,
      true
    );
    assert.equal(
      generateAssessmentSchema.safeParse({ assessmentType: "weekly" }).success,
      true
    );
  });
});
