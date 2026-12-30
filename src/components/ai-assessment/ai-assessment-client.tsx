"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { KeyboardEvent } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Brain,
  CheckCircle2,
  Clock3,
  Loader2,
  Trash2,
  Target,
  Trophy,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { getTodayString } from "@/lib/utils/dates";
import type {
  AIAssessment,
  AIAssessmentQuestionStat,
  AIAssessmentQuestion,
  AIAssessmentReviewQuestion,
  Subject,
  Topic,
} from "@/types/database";
import type { ReactNode } from "react";

interface AIAssessmentClientProps {
  isConfigured: boolean;
  userId: string | null;
  subjects: Subject[];
  topics: Topic[];
  initialAssessments: AIAssessment[];
  questionStats: AIAssessmentQuestionStat[];
  initialError: string | null;
  today: string | null;
  preparationStartDate: string;
}

interface TopicChoice {
  id: string;
  name: string;
  subject_id: string | null;
  subject: string;
}

interface ActiveAssessment {
  assessment: AIAssessment;
  questions: AIAssessmentQuestion[];
  topics: TopicChoice[];
}

interface Review {
  assessment: AIAssessment;
  questions: AIAssessmentReviewQuestion[];
}

type Panel = "home" | "active" | "review";

function mondayOf(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(year, month - 1, day);
  value.setDate(value.getDate() - ((value.getDay() + 6) % 7));
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function addDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(year, month - 1, day + days);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function formatTime(seconds: number) {
  return `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
}

function assessmentLabel(type: AIAssessment["assessment_type"]) {
  return type === "daily" ? "Daily Assessment" : type === "weekly" ? "Weekly Assessment" : "Custom Assessment";
}

function secondsRemaining(assessment: AIAssessment) {
  if (!assessment.time_limit_minutes) return null;
  const elapsed = Math.floor((Date.now() - new Date(assessment.started_at).getTime()) / 1000);
  return Math.max(0, assessment.time_limit_minutes * 60 - elapsed);
}

function messageFromResponse(payload: unknown, fallback: string) {
  if (typeof payload === "object" && payload !== null && "error" in payload && typeof payload.error === "string") {
    return payload.error;
  }
  return fallback;
}

export function AIAssessmentClient({
  isConfigured,
  userId,
  subjects,
  topics,
  initialAssessments,
  questionStats,
  initialError,
  today: initialToday,
  preparationStartDate,
}: AIAssessmentClientProps) {
  const router = useRouter();
  const [assessments, setAssessments] = useState(initialAssessments);
  const [savedQuestionStats, setSavedQuestionStats] = useState(questionStats);
  const [panel, setPanel] = useState<Panel>("home");
  const [active, setActive] = useState<ActiveAssessment | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [selfAssessment, setSelfAssessment] = useState<Record<string, boolean>>({});
  const [questionIndex, setQuestionIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [subjectId, setSubjectId] = useState("");
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [questionCount, setQuestionCount] = useState("10");
  const [customTypes, setCustomTypes] = useState<string[]>(["mcq", "conceptual", "practical"]);
  const [customDifficulty, setCustomDifficulty] = useState<string[]>(["easy", "medium"]);
  const [timeLimit, setTimeLimit] = useState(false);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);
  const [success, setSuccess] = useState<string | null>(null);

  const today = initialToday ?? getTodayString();
  const weekStart = mondayOf(today);
  const weekEnd = addDays(weekStart, 6);
  const officialWeekStart = today >= preparationStartDate && weekStart < preparationStartDate
    ? preparationStartDate
    : weekStart;
  const completedTopics = useMemo(() => topics.filter((topic) => topic.status === "Completed"), [topics]);
  const dailyTopics = completedTopics.filter((topic) => topic.date_completed === today);
  const weeklyTopics = completedTopics.filter((topic) =>
    Boolean(topic.date_completed && topic.date_completed >= officialWeekStart && topic.date_completed <= weekEnd)
  );
  const customTopics = completedTopics.filter((topic) =>
    (!subjectId || topic.subject_id === subjectId) &&
    (!search.trim() || topic.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
  );
  const topicNames = useMemo(() => new Map(topics.map((topic) => [topic.id, topic.name])), [topics]);
  const subjectNames = useMemo(() => new Map(subjects.map((subject) => [subject.id, subject.name])), [subjects]);
  const completedAssessments = assessments.filter((assessment) =>
    assessment.status === "completed" &&
    assessment.assessment_date >= preparationStartDate &&
    assessment.assessment_date <= today
  );
  const scoredAssessments = completedAssessments.filter((assessment) => assessment.percentage !== null);
  const average = completedAssessments.length
    ? scoredAssessments.length
      ? scoredAssessments.reduce((sum, assessment) => sum + Number(assessment.percentage), 0) / scoredAssessments.length
      : 0
    : 0;
  const best = scoredAssessments.length
    ? Math.max(...scoredAssessments.map((assessment) => Number(assessment.percentage)))
    : 0;
  const weakTopics = useMemo(() => {
    const scores = new Map<string, { correct: number; total: number }>();
    const completedIds = new Set(completedAssessments.map((assessment) => assessment.id));
    for (const stat of savedQuestionStats) {
      if (!stat.topic_id || !completedIds.has(stat.assessment_id)) continue;
      const score = scores.get(stat.topic_id) ?? { correct: 0, total: 0 };
      score.total += 1;
      if (stat.is_correct) score.correct += 1;
      scores.set(stat.topic_id, score);
    }
    return [...scores.entries()]
      .filter(([, score]) => score.total > 0)
      .map(([id, score]) => ({ id, name: topicNames.get(id) ?? "Topic", percentage: Math.round(score.correct / score.total * 100) }))
      .filter((item) => item.percentage < 70)
      .sort((left, right) => left.percentage - right.percentage);
  }, [completedAssessments, savedQuestionStats, topicNames]);
  const subjectPerformance = useMemo(() => {
    const scores = new Map<string, { correct: number; total: number }>();
    const completedIds = new Set(completedAssessments.map((assessment) => assessment.id));
    for (const stat of savedQuestionStats) {
      if (!stat.subject_id || !completedIds.has(stat.assessment_id)) continue;
      const score = scores.get(stat.subject_id) ?? { correct: 0, total: 0 };
      score.total += 1;
      if (stat.is_correct) score.correct += 1;
      scores.set(stat.subject_id, score);
    }
    return [...scores.entries()].map(([id, score]) => ({
      id,
      name: subjectNames.get(id) ?? "Subject",
      percentage: Math.round(score.correct / score.total * 100),
      total: score.total,
    })).sort((left, right) => left.name.localeCompare(right.name));
  }, [completedAssessments, savedQuestionStats, subjectNames]);

  useEffect(() => {
    if (panel !== "active" || remainingSeconds === null || remainingSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setRemainingSeconds((value) => value === null ? null : Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [panel, remainingSeconds]);

  async function startAssessment(type: "daily" | "weekly" | "custom") {
    if (type === "weekly" && !window.confirm(`Start a weekly assessment using ${weeklyTopics.length} completed topic${weeklyTopics.length === 1 ? "" : "s"} from ${officialWeekStart} through ${weekEnd}?`)) return;
    if (type === "custom" && selectedTopicIds.length === 0) {
      setError("Select at least one completed topic first.");
      return;
    }
    const count = Number(questionCount);
    if (type === "custom" && (!Number.isInteger(count) || count < 1 || count > 50)) {
      setError("Question count must be between 1 and 50.");
      return;
    }
    if (type === "custom" && customTypes.length === 0) {
      setError("Choose at least one question type.");
      return;
    }
    if (type === "custom" && customDifficulty.length === 0) {
      setError("Choose at least one difficulty.");
      return;
    }

    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch("/api/ai-assessment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assessmentType: type,
          topicIds: type === "custom" ? selectedTopicIds : undefined,
          questionCount: type === "weekly" ? 20 : type === "daily" ? 10 : count,
          questionTypes: type === "custom" ? customTypes : ["mcq", "conceptual", "practical"],
          difficulties: type === "custom" ? customDifficulty : type === "weekly" ? ["easy", "medium", "hard"] : ["easy", "medium"],
          timeLimitMinutes: timeLimit ? 20 : null,
        }),
      });
      const payload = await response.json() as { assessment?: AIAssessment; questions?: AIAssessmentQuestion[]; topics?: TopicChoice[]; error?: string };
      if (!response.ok || !payload.assessment || !payload.questions) throw new Error(messageFromResponse(payload, "Could not generate assessment."));
      setActive({ assessment: payload.assessment, questions: payload.questions, topics: payload.topics ?? [] });
      setAnswers({});
      setSelfAssessment({});
      setQuestionIndex(0);
      setRemainingSeconds(secondsRemaining(payload.assessment));
      setPanel("active");
      setAssessments((current) => [payload.assessment as AIAssessment, ...current]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not generate assessment.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteAssessment(assessment: AIAssessment) {
    if (busy) return;
    const confirmed = window.confirm(
      `Permanently delete this ${assessmentLabel(assessment.assessment_type)} from ${assessment.assessment_date}? Its questions, answers, score, and review history will also be deleted. This cannot be undone.`
    );
    if (!confirmed) return;

    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch(`/api/ai-assessment/${assessment.id}`, { method: "DELETE" });
      const payload = await response.json() as { deleted?: unknown; error?: unknown };
      if (!response.ok || payload.deleted !== true) {
        throw new Error(messageFromResponse(payload, "Could not delete this assessment."));
      }
      setAssessments((current) => current.filter((item) => item.id !== assessment.id));
      setSavedQuestionStats((current) => current.filter((item) => item.assessment_id !== assessment.id));
      setSuccess("Assessment and its answers, score, and review history were deleted.");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete this assessment.");
    } finally {
      setBusy(false);
    }
  }

  async function clearAssessmentHistory() {
    if (busy || !userId) return;
    const confirmed = window.confirm(
      "PERMANENTLY DELETE ALL of your AI assessment history? This removes your assessments, questions, answers, scores, and review history. It cannot be undone and will not delete any other learning data."
    );
    if (!confirmed) return;

    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch("/api/ai-assessment", { method: "DELETE" });
      const payload = await response.json() as { deleted?: unknown; error?: unknown };
      if (!response.ok || typeof payload.deleted !== "number" || !Number.isInteger(payload.deleted)) {
        throw new Error(messageFromResponse(payload, "Could not clear assessment history."));
      }
      setAssessments([]);
      setSavedQuestionStats([]);
      setSuccess(`AI assessment history cleared (${payload.deleted} assessment${payload.deleted === 1 ? "" : "s"} deleted).`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not clear assessment history.");
    } finally {
      setBusy(false);
    }
  }

  async function openAssessment(assessment: AIAssessment) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/ai-assessment/${assessment.id}`);
      const payload = await response.json() as {
        assessment?: AIAssessment;
        questions?: AIAssessmentQuestion[];
        review?: { assessment: AIAssessment; questions: AIAssessmentReviewQuestion[] };
        error?: string;
      };
      if (!response.ok) throw new Error(messageFromResponse(payload, "Could not open this assessment."));
      if (payload.review?.assessment) {
        setReview(payload.review);
        setPanel("review");
      } else if (payload.assessment && payload.questions) {
        setActive({
          assessment: payload.assessment,
          questions: payload.questions,
          topics: payload.assessment.topic_ids.map((id) => ({
            id,
            name: topicNames.get(id) ?? "Topic",
            subject_id: topics.find((topic) => topic.id === id)?.subject_id ?? null,
            subject: subjectNames.get(topics.find((topic) => topic.id === id)?.subject_id ?? "") ?? "Unassigned",
          })),
        });
        setAnswers({});
        setSelfAssessment({});
        setQuestionIndex(0);
        setRemainingSeconds(secondsRemaining(payload.assessment));
        setPanel("active");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not open this assessment.");
    } finally {
      setBusy(false);
    }
  }

  async function submitAssessment() {
    if (!active || busy) return;
    if (!window.confirm("Submit this assessment? Your answers cannot be changed afterwards.")) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/ai-assessment/${active.assessment.id}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          answers: active.questions.map((question) => ({
            question_id: question.id,
            answer_text: answers[question.id] ?? "",
            ...(question.question_type === "coding" ? { self_assessment: selfAssessment[question.id] ?? false } : {}),
          })),
        }),
      });
      const payload = await response.json() as { result?: { score: number; percentage: number }; error?: string };
      if (!response.ok || !payload.result) throw new Error(messageFromResponse(payload, "Could not submit assessment."));

      const reviewResponse = await fetch(`/api/ai-assessment/${active.assessment.id}`);
      const reviewPayload = await reviewResponse.json() as { review?: Review; error?: string };
      if (!reviewResponse.ok || !reviewPayload.review) throw new Error(messageFromResponse(reviewPayload, "Submitted, but the answer review could not be loaded."));
      setReview(reviewPayload.review);
      setSavedQuestionStats((current) => [
        ...current.filter((stat) => stat.assessment_id !== active.assessment.id),
        ...reviewPayload.review!.questions.map((question) => ({
          assessment_id: active.assessment.id,
          topic_id: question.topic_id,
          subject_id: question.subject_id,
          is_correct: question.is_correct,
        })),
      ]);
      setAssessments((current) => current.map((item) =>
        item.id === active.assessment.id
          ? { ...item, status: "completed", score: payload.result?.score ?? null, percentage: payload.result?.percentage ?? null, completed_at: new Date().toISOString() }
          : item
      ));
      setActive(null);
      setPanel("review");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not submit assessment.");
    } finally {
      setBusy(false);
    }
  }

  function closeToHome() {
    setPanel("home");
    setActive(null);
    setReview(null);
    setError(null);
  }

  function exitActiveAssessment() {
    const hasAnswers =
      Object.values(answers).some((answer) => answer.trim().length > 0) ||
      Object.values(selfAssessment).some((value) => value !== undefined);
    if (hasAnswers && !window.confirm("Your in-progress assessment is saved, but answers are only saved on submission. Exit and lose the answers entered in this browser session?")) return;
    closeToHome();
  }

  function toggleValue(values: string[], value: string, setter: (next: string[]) => void) {
    setter(values.includes(value) ? values.filter((item) => item !== value) : [...values, value]);
  }

  function handleCodeKeyDown(event: KeyboardEvent<HTMLTextAreaElement>, questionId: string) {
    if (event.key !== "Tab") return;
    event.preventDefault();
    const textarea = event.currentTarget;
    const value = answers[questionId] ?? "";
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const indentation = "    ";
    const nextValue = `${value.slice(0, start)}${indentation}${value.slice(end)}`;
    setAnswers((current) => ({ ...current, [questionId]: nextValue }));
    requestAnimationFrame(() => {
      textarea.selectionStart = start + indentation.length;
      textarea.selectionEnd = start + indentation.length;
    });
  }

  if (!isConfigured) {
    return <EmptyState icon={<Brain className="h-5 w-5" />} title="Supabase setup required" description="Connect Supabase to save private AI assessment records." />;
  }
  if (!userId) {
    return <EmptyState icon={<AlertCircle className="h-5 w-5 text-amber-400" />} title="Sign in to use AI Assessment" description="Your assessments and answers are private to your account." />;
  }

  if (panel === "active" && active) {
    const question = active.questions[questionIndex];
    const topic = active.topics.find((item) => item.id === question.topic_id);
    const isAnswered = (item: AIAssessmentQuestion) =>
      (answers[item.id] ?? "").trim().length > 0 ||
      (item.question_type === "coding" && selfAssessment[item.id] !== undefined);
    const answeredCount = active.questions.filter(isAnswered).length;
    const timedOut = remainingSeconds === 0;
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="ghost" disabled={busy} onClick={exitActiveAssessment}><ArrowLeft className="h-4 w-4" /> Exit assessment</Button>
          <div className="flex items-center gap-2 text-sm text-[#8ba2be]">
            {remainingSeconds !== null && <Badge variant={timedOut ? "rose" : "amber"}><Clock3 className="mr-1 h-3 w-3" />{formatTime(remainingSeconds)}</Badge>}
            <span>{answeredCount}/{active.questions.length} answered</span>
          </div>
        </div>
        {timedOut && <Notice kind="warning">Time is up. You can submit your current answers now.</Notice>}
        <div className="flex flex-wrap gap-2" aria-label="Question navigation">
          {active.questions.map((item, index) => (
            <button key={item.id} type="button" disabled={timedOut} onClick={() => setQuestionIndex(index)} aria-label={`Go to question ${index + 1}, ${isAnswered(item) ? "answered" : "unanswered"}`} title={`Question ${index + 1}: ${isAnswered(item) ? "answered" : "unanswered"}`} className={`h-9 w-9 rounded-lg border text-xs font-semibold disabled:opacity-40 ${index === questionIndex ? "border-teal-300 bg-teal-500/20 text-teal-100 ring-1 ring-teal-300/50" : isAnswered(item) ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-200" : "border-[#29466b] bg-[#0b1829] text-slate-400"}`}>
              {index + 1}
            </button>
          ))}
        </div>
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="sky">{question.question_type}</Badge>
              <Badge variant={question.difficulty === "hard" ? "rose" : question.difficulty === "medium" ? "amber" : "emerald"}>{question.difficulty}</Badge>
              {topic && <span className="text-xs text-[#8ba2be]">{topic.subject} · {topic.name}</span>}
            </div>
            <CardTitle className="pt-2">Question {questionIndex + 1} of {active.questions.length}</CardTitle>
            <CardDescription>{question.question_text}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {question.question_type === "coding" && (
              <div className="space-y-2 rounded-lg border border-[#29466b] bg-[#0b1829] p-3 text-xs">
                <p className="whitespace-pre-wrap text-slate-200">{question.problem_statement}</p>
                {question.sample_input && <p><span className="text-[#8ba2be]">Sample input: </span><code>{question.sample_input}</code></p>}
                {question.sample_output && <p><span className="text-[#8ba2be]">Sample output: </span><code>{question.sample_output}</code></p>}
                <p className="whitespace-pre-wrap text-[#8ba2be]"><span className="text-slate-300">Evaluation criteria: </span>{question.evaluation_criteria}</p>
              </div>
            )}
            {question.question_type === "mcq" ? (
              question.options.length === 4 ? (
                <fieldset className="space-y-2" aria-label="Multiple-choice answers">
                  <legend className="mb-2 text-xs font-medium text-[#8ba2be]">Choose one answer</legend>
                  {question.options.map((option, index) => {
                    const selected = answers[question.id] === option;
                    const label = String.fromCharCode(65 + index);
                    return (
                      <button
                        key={`${question.id}-${index}`}
                        type="button"
                        disabled={timedOut}
                        aria-pressed={selected}
                        onClick={() => setAnswers((current) => ({ ...current, [question.id]: option }))}
                        className={`flex min-h-14 w-full items-start gap-3 rounded-xl border p-3 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                          selected
                            ? "border-teal-300 bg-teal-500/15 text-teal-50 ring-2 ring-teal-400/35"
                            : "border-[#29466b] bg-[#0b1829] text-slate-100 hover:border-teal-500/60 hover:bg-[#12263f]"
                        }`}
                      >
                        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
                          selected ? "border-teal-300 bg-teal-400 text-[#07111f]" : "border-[#456080] bg-[#142944] text-slate-200"
                        }`}>{label}</span>
                        <span className="min-w-0 flex-1 whitespace-pre-wrap break-words pt-1">{option}</span>
                        {selected && <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-teal-300" aria-label="Selected" />}
                      </button>
                    );
                  })}
                </fieldset>
              ) : (
                <p role="alert" className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                  This saved multiple-choice question has {question.options.length} options. Four options are required, so it cannot be answered safely.
                </p>
              )
            ) : (
              <div className="space-y-3">
                {question.question_type === "coding" ? (
                  <>
                    <div className="flex items-center justify-between rounded-t-lg border border-b-0 border-[#29466b] bg-[#142944] px-3 py-2">
                      <span className="text-xs font-semibold text-teal-200">Python</span>
                      <span className="text-[11px] text-[#8ba2be]">Code is saved as text only; it is not executed</span>
                    </div>
                    <textarea
                      value={answers[question.id] ?? ""}
                      disabled={timedOut}
                      onChange={(event) => setAnswers((current) => ({ ...current, [question.id]: event.target.value }))}
                      onKeyDown={(event) => handleCodeKeyDown(event, question.id)}
                      rows={14}
                      maxLength={10000}
                      spellCheck={false}
                      autoCapitalize="off"
                      autoCorrect="off"
                      wrap="off"
                      aria-label="Python code answer"
                      placeholder="Write your code here..."
                      className={`${textareaClass} -mt-3 rounded-t-none font-mono text-sm leading-6 tab-size-4`}
                    />
                  </>
                ) : (
                  <label className="block space-y-2">
                    <span className="text-xs font-medium text-[#8ba2be]">{question.question_type === "conceptual" ? "Your explanation" : "Your solution or explanation"}</span>
                    <textarea
                      value={answers[question.id] ?? ""}
                      disabled={timedOut}
                      onChange={(event) => setAnswers((current) => ({ ...current, [question.id]: event.target.value }))}
                      rows={7}
                      maxLength={10000}
                      aria-label={question.question_type === "conceptual" ? "Conceptual answer" : "Practical answer"}
                      placeholder={question.question_type === "conceptual" ? "Write your explanation here..." : "Write your solution or explanation here..."}
                      className={textareaClass}
                    />
                  </label>
                )}
                {question.question_type === "coding" && (
                  <fieldset className="rounded-lg border border-[#1c324f] p-3">
                    <legend className="px-1 text-xs text-[#8ba2be]">Manual self-assessment (no code execution)</legend>
                    <div className="flex flex-wrap gap-4 text-xs text-slate-200">
                      <label className="flex items-center gap-2"><input type="radio" disabled={timedOut} name={`self-${question.id}`} checked={selfAssessment[question.id] === true} onChange={() => setSelfAssessment((current) => ({ ...current, [question.id]: true }))} className="accent-teal-400" /> I met the rubric</label>
                      <label className="flex items-center gap-2"><input type="radio" disabled={timedOut} name={`self-${question.id}`} checked={selfAssessment[question.id] === false} onChange={() => setSelfAssessment((current) => ({ ...current, [question.id]: false }))} className="accent-teal-400" /> I need more practice</label>
                    </div>
                  </fieldset>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1c324f] pt-4">
              <Button variant="outline" disabled={questionIndex === 0} onClick={() => setQuestionIndex((index) => Math.max(0, index - 1))}><ArrowLeft className="h-4 w-4" /> Previous</Button>
              <div className="flex flex-wrap gap-2">
                {questionIndex < active.questions.length - 1 && !timedOut && (
                  <Button onClick={() => setQuestionIndex((index) => Math.min(active.questions.length - 1, index + 1))}>Next <ArrowRight className="h-4 w-4" /></Button>
                )}
                <Button variant={questionIndex === active.questions.length - 1 || timedOut ? "primary" : "outline"} disabled={busy} onClick={submitAssessment}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Submit assessment
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (panel === "review" && review) {
    const correct = review.questions.filter((question) => question.is_correct).length;
    const topicScores = new Map<string, { correct: number; total: number }>();
    for (const question of review.questions) {
      const key = question.topic_id ?? "unassigned";
      const current = topicScores.get(key) ?? { correct: 0, total: 0 };
      current.total += 1;
      if (question.is_correct) current.correct += 1;
      topicScores.set(key, current);
    }
    return (
      <div className="space-y-5">
        <Button variant="ghost" onClick={closeToHome}><ArrowLeft className="h-4 w-4" /> Back to assessments</Button>
        <div className="grid gap-3 sm:grid-cols-3">
          <Metric icon={<Trophy />} label="Score" value={`${correct}/${review.questions.length}`} />
          <Metric icon={<Target />} label="Percentage" value={`${Number(review.assessment.percentage ?? 0).toFixed(1)}%`} />
          <Metric icon={<Brain />} label="Assessment" value={assessmentLabel(review.assessment.assessment_type)} />
        </div>
        <Card>
          <CardHeader><CardTitle>Topic-wise performance</CardTitle><CardDescription>Use lower-scoring topics to plan your next revision.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            {[...topicScores.entries()].map(([id, score]) => {
              const percentage = Math.round(score.correct / score.total * 100);
              return <div key={id}><div className="mb-1 flex justify-between gap-3 text-xs"><span>{topicNames.get(id) ?? "Unassigned topic"}</span><span className={percentage < 70 ? "text-amber-300" : "text-teal-300"}>{score.correct}/{score.total} · {percentage}%</span></div><div className="h-2 overflow-hidden rounded-full bg-[#1c324f]"><div className={`h-full ${percentage < 70 ? "bg-amber-400" : "bg-teal-400"}`} style={{ width: `${percentage}%` }} /></div></div>;
            })}
            <Link href="/revisions" className="inline-flex items-center gap-1 text-xs text-teal-300 hover:text-teal-200">Plan a revision for weak topics <ArrowRight className="h-3 w-3" /></Link>
          </CardContent>
        </Card>
        <div className="space-y-3">
          {review.questions.map((question, index) => (
            <Card key={question.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle>Question {index + 1} · {topicNames.get(question.topic_id ?? "") ?? "Topic"}</CardTitle>
                  <Badge variant={question.is_correct ? "emerald" : "rose"}>{question.question_type === "coding" ? `Self-assessed ${question.is_correct ? "met rubric" : "needs practice"}` : question.is_correct ? "Correct" : "Review"}</Badge>
                </div>
                <CardDescription>{question.question_text}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div><p className="text-[#8ba2be]">Your answer:</p><pre className={`mt-1 whitespace-pre-wrap break-words text-slate-100 ${question.question_type === "coding" ? "font-mono text-xs leading-5" : "font-sans text-xs"}`}>{question.answer_text || "No answer"}</pre></div>
                <p><span className="text-[#8ba2be]">{question.question_type === "coding" ? "Expected approach: " : "Correct answer: "}</span>{question.correct_answer}</p>
                <p className="text-teal-100"><span className="text-[#8ba2be]">Explanation: </span>{question.explanation}</p>
                {question.question_type === "coding" && <p className="text-amber-200">Coding responses were not executed; score reflects your manual self-assessment against the rubric.</p>}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (initialError) return <Notice kind="error">{initialError}</Notice>;

  return (
    <div className="space-y-5">
      {error && <Notice kind="error">{error}</Notice>}
      {success && <Notice kind="success">{success}</Notice>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={<CheckCircle2 />} label="Assessments completed" value={String(completedAssessments.length)} />
        <Metric icon={<Target />} label="Average score" value={`${average.toFixed(1)}%`} />
        <Metric icon={<Trophy />} label="Best score" value={`${best.toFixed(1)}%`} />
        <Metric icon={<Brain />} label="Weak topics identified" value={String(weakTopics.length)} />
      </div>
      <label className="flex items-center gap-2 text-xs text-[#8ba2be]"><input type="checkbox" checked={timeLimit} onChange={(event) => setTimeLimit(event.target.checked)} className="accent-teal-400" /> Use an optional 20-minute timer for the next assessment</label>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>Daily Assessment</CardTitle><CardDescription>Questions only from topics marked Completed today ({today}). Default: 10 questions, easy/medium.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-[#8ba2be]">{dailyTopics.length} completed topic{dailyTopics.length === 1 ? "" : "s"} eligible.</p>
            <Button className="w-full" disabled={busy || dailyTopics.length === 0} onClick={() => startAssessment("daily")}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Brain className="h-4 w-4" />} Start daily assessment</Button>
            {dailyTopics.length === 0 && <p className="text-xs text-amber-200">Complete a learning topic today to unlock this assessment.</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Weekly Assessment</CardTitle><CardDescription>Mixes topics completed from Monday {officialWeekStart} through Sunday {weekEnd}. Default: 20 questions.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-[#8ba2be]">{weeklyTopics.length} completed topic{weeklyTopics.length === 1 ? "" : "s"} eligible.</p>
            {weeklyTopics.length > 0 && <div className="max-h-24 space-y-1 overflow-y-auto rounded-lg border border-[#1c324f] p-2 text-xs">{weeklyTopics.map((topic) => <p key={topic.id}>{topic.name} <span className="text-[#8ba2be]">· {subjectNames.get(topic.subject_id ?? "") ?? "Unassigned"}</span></p>)}</div>}
            <Button className="w-full" disabled={busy || weeklyTopics.length === 0} onClick={() => startAssessment("weekly")}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Brain className="h-4 w-4" />} Review topics & start</Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Custom Assessment</CardTitle><CardDescription>Choose one subject and one or more completed topics.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <select className={controlClass} value={subjectId} onChange={(event) => { setSubjectId(event.target.value); setSelectedTopicIds([]); }} aria-label="Subject">
              <option value="">All subjects</option>
              {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
            </select>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search completed topics" className={controlClass} aria-label="Search completed topics" />
            <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-[#1c324f] p-2">
              {customTopics.length === 0 ? <p className="p-2 text-xs text-[#8ba2be]">No completed topics match this subject and search.</p> : customTopics.map((topic) => (
                <label key={topic.id} className="flex items-start gap-2 rounded-md p-1.5 text-xs text-slate-200 hover:bg-[#142944]">
                  <input type="checkbox" checked={selectedTopicIds.includes(topic.id)} onChange={() => setSelectedTopicIds((ids) => ids.includes(topic.id) ? ids.filter((id) => id !== topic.id) : [...ids, topic.id])} className="mt-0.5 accent-teal-400" />
                  <span>{topic.name}<span className="block text-[10px] text-[#8ba2be]">{subjectNames.get(topic.subject_id ?? "") ?? "Unassigned"} · completed {topic.date_completed ?? "date unavailable"}</span></span>
                </label>
              ))}
            </div>
            <label className="block text-xs text-[#8ba2be]">Number of questions
              <input type="number" min={1} max={50} value={questionCount} onChange={(event) => setQuestionCount(event.target.value)} className={`${controlClass} mt-1`} />
            </label>
            <fieldset className="space-y-1">
              <legend className="text-xs text-[#8ba2be]">Question types</legend>
              <div className="flex flex-wrap gap-2">{[["mcq", "MCQ"], ["conceptual", "Conceptual"], ["practical", "Practical"], ["coding", "Coding"]].map(([value, label]) => <label key={value} className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={customTypes.includes(value)} onChange={() => toggleValue(customTypes, value, setCustomTypes)} className="accent-teal-400" />{label}</label>)}</div>
            </fieldset>
            <fieldset className="space-y-1">
              <legend className="text-xs text-[#8ba2be]">Difficulty</legend>
              <div className="flex flex-wrap gap-2">{[["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]].map(([value, label]) => <label key={value} className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={customDifficulty.includes(value)} onChange={() => toggleValue(customDifficulty, value, setCustomDifficulty)} className="accent-teal-400" />{label}</label>)}</div>
            </fieldset>
            <Button className="w-full" disabled={busy || selectedTopicIds.length === 0} onClick={() => startAssessment("custom")}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Brain className="h-4 w-4" />} Generate custom test</Button>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle>Previous Tests</CardTitle>
                <CardDescription>Open an in-progress assessment or review submitted answers.</CardDescription>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="shrink-0 self-start border-rose-500/40 text-rose-200 hover:bg-rose-500/10"
                disabled={busy || !userId || assessments.length === 0}
                onClick={clearAssessmentHistory}
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear All My AI Assessment History
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {assessments.length === 0 ? <p className="text-xs text-[#8ba2be]">No assessments yet. Assessments appear here after generation.</p> : assessments.map((assessment) => (
              <div key={assessment.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1c324f] bg-[#0b1829] p-3">
                <div>
                  <p className="text-sm font-medium">{assessmentLabel(assessment.assessment_type)}</p>
                  <p className="text-[11px] text-[#8ba2be]">{assessment.assessment_date} · {assessment.question_count} questions · {assessment.status === "completed" ? `${Number(assessment.percentage ?? 0).toFixed(1)}%` : "In progress"}</p>
                  {assessment.assessment_date < preparationStartDate && <p className="mt-1 text-[10px] text-amber-200">Setup/testing history · excluded from official statistics</p>}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => openAssessment(assessment)}>{assessment.status === "completed" ? "Review" : "Resume"}</Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-rose-500/40 text-rose-200 hover:bg-rose-500/10"
                    disabled={busy || !userId}
                    onClick={() => deleteAssessment(assessment)}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Weak Topics Analysis</CardTitle><CardDescription>Topics below 70% based on submitted answers across your completed assessments.</CardDescription></CardHeader>
          <CardContent className="space-y-2">
            {weakTopics.length === 0 ? <p className="text-xs text-[#8ba2be]">Submit an assessment and review its results to identify topics for revision.</p> : weakTopics.map((topic) => <div key={topic.id} className="flex items-center justify-between rounded-lg border border-amber-500/20 bg-amber-500/5 p-3"><span className="text-xs">{topic.name}</span><Badge variant="amber">{topic.percentage}% · revise</Badge></div>)}
            {weakTopics.length > 0 && <Link href="/revisions" className="inline-flex items-center gap-1 pt-2 text-xs text-teal-300 hover:text-teal-200">Open Revision Tracker <ArrowRight className="h-3 w-3" /></Link>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Assessment Performance</CardTitle><CardDescription>Answer accuracy by subject from your preparation start date onward.</CardDescription></CardHeader>
          <CardContent className="space-y-2">
            {subjectPerformance.length === 0
              ? <p className="text-xs text-[#8ba2be]">Subject performance will appear after you complete an assessment.</p>
              : subjectPerformance.map((item) => <div key={item.id} className="flex items-center justify-between gap-3 rounded-lg border border-[#1c324f] p-3"><span className="text-xs">{item.name} <span className="text-[#8ba2be]">· {item.total} response{item.total === 1 ? "" : "s"}</span></span><Badge variant={item.percentage < 70 ? "amber" : "emerald"}>{item.percentage}%</Badge></div>)}
          </CardContent>
        </Card>
      </div>

      <p className="text-[11px] text-[#647f9f]">AI generation uses server-only GEMINI_API_KEY (primary) with optional GROQ_API_KEY fallback. No sample questions or simulated results are used.</p>
    </div>
  );
}

function Metric({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return <Card><CardContent className="flex items-center gap-3 p-4"><span className="text-teal-300">{icon}</span><div><p className="text-xs text-[#8ba2be]">{label}</p><p className="text-lg font-semibold">{value}</p></div></CardContent></Card>;
}

function Notice({ kind, children }: { kind: "error" | "warning" | "success"; children: ReactNode }) {
  const styles = kind === "error"
    ? "border-rose-500/35 bg-rose-500/10 text-rose-200"
    : kind === "success"
      ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
      : "border-amber-500/35 bg-amber-500/10 text-amber-200";
  return <p role={kind === "error" ? "alert" : "status"} className={`rounded-lg border p-3 text-xs ${styles}`}>{children}</p>;
}

const controlClass = "w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 py-2 text-xs text-slate-100 outline-none focus:border-teal-400";
const textareaClass = `${controlClass} resize-y`;
