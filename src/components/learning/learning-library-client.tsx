"use client";

import { useEffect, useMemo, useState, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BookOpen,
  Clock3,
  Loader2,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { createClient } from "@/lib/supabase/client";
import { formatSupabaseError } from "@/lib/supabase/errors";
import { formatDisplayDate, formatMinutes, getTodayString } from "@/lib/utils/dates";
import type { DifficultyLevel, Subject, Topic } from "@/types/database";

type LearningStatus = "Not Started" | "In Progress" | "Completed";

interface LearningLibraryClientProps {
  isConfigured: boolean;
  userId: string | null;
  initialSubjects: Subject[];
  initialTopics: Topic[];
  initialError: string | null;
}

interface TopicForm {
  name: string;
  subjectId: string;
  description: string;
  learningObjective: string;
  difficulty: DifficultyLevel;
  status: Topic["status"];
  dateStarted: string;
  dateCompleted: string;
  totalTimeMinutes: number;
}

const LEARNING_STATUSES: LearningStatus[] = ["Not Started", "In Progress", "Completed"];
const DIFFICULTIES: DifficultyLevel[] = ["Beginner", "Intermediate", "Advanced"];

function emptyTopicForm(subjectId = ""): TopicForm {
  return {
    name: "",
    subjectId,
    description: "",
    learningObjective: "",
    difficulty: "Beginner",
    status: "Not Started",
    dateStarted: "",
    dateCompleted: "",
    totalTimeMinutes: 0,
  };
}

function statusVariant(status: string): "default" | "sky" | "emerald" | "amber" | "rose" {
  if (status === "Completed") return "emerald";
  if (status === "In Progress") return "sky";
  if (status === "Needs Revision") return "rose";
  if (status === "Pending") return "amber";
  return "default";
}

export function LearningLibraryClient({
  isConfigured,
  userId,
  initialSubjects,
  initialTopics,
  initialError,
}: LearningLibraryClientProps) {
  const [subjects, setSubjects] = useState(initialSubjects);
  const [topics, setTopics] = useState(initialTopics);
  const [error, setError] = useState(initialError);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [topicEditor, setTopicEditor] = useState<{ topic: Topic | null; form: TopicForm } | null>(null);
  const [deletingTopic, setDeletingTopic] = useState<Topic | null>(null);
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [subjectName, setSubjectName] = useState("");
  const [duplicateSubject, setDuplicateSubject] = useState<Subject | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  useEffect(() => {
    setSubjects(initialSubjects);
    setTopics(initialTopics);
    setError(initialError);
  }, [initialSubjects, initialTopics, initialError]);

  const subjectsById = useMemo(
    () => new Map(subjects.map((subject) => [subject.id, subject])),
    [subjects]
  );
  const filteredTopics = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return topics.filter((topic) => {
      const matchesSubject =
        subjectFilter === "all" ||
        (subjectFilter === "unassigned" ? !topic.subject_id : topic.subject_id === subjectFilter);
      const matchesStatus = statusFilter === "all" || topic.status === statusFilter;
      const matchesQuery =
        !normalizedQuery ||
        [topic.name, topic.description, topic.learning_objective]
          .some((value) => value.toLocaleLowerCase().includes(normalizedQuery));
      return matchesSubject && matchesStatus && matchesQuery;
    });
  }, [topics, query, subjectFilter, statusFilter]);
  const statuses = useMemo(
    () => [...new Set([...LEARNING_STATUSES, ...topics.map((topic) => topic.status)])],
    [topics]
  );

  async function getAuthenticatedClient() {
    const supabase = createClient();
    if (!supabase) throw new Error("Supabase is not configured. See the setup guide in Settings.");
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user || user.id !== userId) {
      throw new Error(authError?.message ?? "Your session changed. Sign in again and retry.");
    }
    return { supabase, user };
  }

  function openCreateTopic(subjectId?: string) {
    setModalError(null);
    const selectedSubjectId = subjectId ??
      (subjectFilter !== "all" && subjectFilter !== "unassigned" ? subjectFilter : "");
    setTopicEditor({ topic: null, form: emptyTopicForm(selectedSubjectId) });
  }

  function showAllSubjectTopics(subjectId: string) {
    setSubjectFilter(subjectId);
    setQuery("");
    setStatusFilter("all");
  }

  function viewExistingSubject(subject: Subject) {
    showAllSubjectTopics(subject.id);
    setDuplicateSubject(null);
    setModalError(null);
    setSubjectModalOpen(false);
    setSuccess(`Showing existing subject "${subject.name}".`);
  }

  function addTopicToExistingSubject(subject: Subject) {
    showAllSubjectTopics(subject.id);
    setDuplicateSubject(null);
    setModalError(null);
    setSubjectModalOpen(false);
    setTopicEditor({ topic: null, form: emptyTopicForm(subject.id) });
  }

  function openEditTopic(topic: Topic) {
    setModalError(null);
    setTopicEditor({
      topic,
      form: {
        name: topic.name,
        subjectId: topic.subject_id ?? "",
        description: topic.description,
        learningObjective: topic.learning_objective,
        difficulty: topic.difficulty,
        status: topic.status,
        dateStarted: topic.date_started ?? "",
        dateCompleted: topic.date_completed ?? "",
        totalTimeMinutes: topic.total_time_minutes,
      },
    });
  }

  async function saveTopic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!topicEditor) return;
    const form = topicEditor.form;
    const name = form.name.trim();
    if (!name) {
      setModalError("Enter a topic name.");
      return;
    }
    if (!Number.isInteger(form.totalTimeMinutes) || form.totalTimeMinutes < 0) {
      setModalError("Study time must be a non-negative number of whole minutes.");
      return;
    }
    if (form.dateStarted && form.dateCompleted && form.dateCompleted < form.dateStarted) {
      setModalError("Completion date cannot be earlier than the learning start date.");
      return;
    }
    if (form.subjectId && !subjectsById.has(form.subjectId)) {
      setModalError("The selected subject is unavailable.");
      return;
    }

    setBusy(true);
    setModalError(null);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await getAuthenticatedClient();
      const values = {
        name,
        subject_id: form.subjectId || null,
        description: form.description.trim(),
        learning_objective: form.learningObjective.trim(),
        difficulty: form.difficulty,
        status: form.status,
        date_started: form.dateStarted || null,
        date_completed: form.dateCompleted || null,
        total_time_minutes: Math.round(form.totalTimeMinutes),
      };

      if (topicEditor.topic) {
        const { data, error: updateError } = await supabase
          .from("topics")
          .update(values)
          .eq("id", topicEditor.topic.id)
          .eq("user_id", user.id)
          .select()
          .single();
        if (updateError) throw new Error(formatSupabaseError(updateError));
        setTopics((current) => current.map((topic) => topic.id === data.id ? data as Topic : topic));
        setSuccess(`Updated "${name}".`);
      } else {
        const { data, error: insertError } = await supabase
          .from("topics")
          .insert({ ...values, user_id: user.id })
          .select()
          .single();
        if (insertError) throw new Error(formatSupabaseError(insertError));
        setTopics((current) => [...current, data as Topic]);
        setSuccess(`Added "${name}" to My Learning.`);
      }

      setTopicEditor(null);
    } catch (caught) {
      setModalError(caught instanceof Error ? caught.message : "Could not save this topic.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteTopic() {
    if (!deletingTopic) return;
    setBusy(true);
    setModalError(null);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await getAuthenticatedClient();
      const { data, error: deleteError } = await supabase
        .from("topics")
        .delete()
        .eq("id", deletingTopic.id)
        .eq("user_id", user.id)
        .select("id")
        .single();
      if (deleteError) throw new Error(formatSupabaseError(deleteError));
      setTopics((current) => current.filter((topic) => topic.id !== data.id));
      setDeletingTopic(null);
      setSuccess(`Deleted "${deletingTopic.name}". Linked planner tasks and resources remain; the database clears their topic reference.`);
    } catch (caught) {
      setModalError(caught instanceof Error ? caught.message : "Could not delete this topic.");
    } finally {
      setBusy(false);
    }
  }

  async function addSubject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = subjectName.trim().replace(/\s+/g, " ");
    if (!name) {
      setModalError("Enter a subject name.");
      return;
    }
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (!slug) {
      setModalError("Use at least one letter or number in the subject name.");
      return;
    }
    setBusy(true);
    setModalError(null);
    setDuplicateSubject(null);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await getAuthenticatedClient();
      const { data: existingSubject, error: lookupError } = await supabase
        .from("subjects")
        .select("*")
        .eq("user_id", user.id)
        .eq("slug", slug)
        .maybeSingle();
      if (lookupError) throw new Error(formatSupabaseError(lookupError));
      if (existingSubject) {
        setDuplicateSubject(existingSubject as Subject);
        setModalError("This subject already exists. Please use the existing subject.");
        return;
      }

      const { data, error: insertError } = await supabase
        .from("subjects")
        .insert({
          user_id: user.id,
          name,
          slug,
          category: "Custom",
          color: "#14b8a6",
          default_duration_minutes: 30,
          description: "",
          sort_order: subjects.length,
        })
        .select()
        .single();
      if (insertError) {
        if (insertError.code === "23505") {
          const { data: racedSubject, error: racedLookupError } = await supabase
            .from("subjects")
            .select("*")
            .eq("user_id", user.id)
            .eq("slug", slug)
            .maybeSingle();
          if (racedLookupError) {
            throw new Error(
              `This subject already exists. Please use the existing subject. Existing subject details could not be loaded: ${formatSupabaseError(racedLookupError)}`
            );
          }
          if (racedSubject) setDuplicateSubject(racedSubject as Subject);
          setModalError("This subject already exists. Please use the existing subject.");
          return;
        }
        throw new Error(formatSupabaseError(insertError));
      }
      setSubjects((current) => [...current, data as Subject].sort((a, b) => a.name.localeCompare(b.name)));
      setSubjectName("");
      setDuplicateSubject(null);
      setSubjectModalOpen(false);
      setSuccess(`Added subject "${name}".`);
    } catch (caught) {
      setModalError(caught instanceof Error ? caught.message : "Could not add this subject.");
    } finally {
      setBusy(false);
    }
  }

  if (!isConfigured) {
    return (
      <EmptyState
        icon={<BookOpen className="h-5 w-5" />}
        title="Supabase credentials required"
        description="Configure Supabase in Settings to create and sync subjects and learning topics."
        action={<Link className="text-sm text-teal-300 underline" href="/settings#supabase-setup">Open setup guide</Link>}
      />
    );
  }

  if (!userId) {
    return (
      <EmptyState
        icon={<AlertCircle className="h-5 w-5 text-amber-400" />}
        title="Sign in to access My Learning"
        description="Subjects and topics are private to your authenticated Supabase account."
        action={<Link className="text-sm text-teal-300 underline" href="/login?redirectedFrom=/learning">Sign in</Link>}
      />
    );
  }

  const groupedTopics = subjects.map((subject) => ({
    subject,
    topics: filteredTopics.filter((topic) => topic.subject_id === subject.id),
  }));
  const unassignedTopics = filteredTopics.filter((topic) => !topic.subject_id);

  return (
    <div className="space-y-6">
      {error && <Notice kind="error" onDismiss={() => setError(null)}>{error}</Notice>}
      {success && <Notice kind="success" onDismiss={() => setSuccess(null)}>{success}</Notice>}

      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryCard label="Subjects" value={String(subjects.length)} />
        <SummaryCard label="Learning topics" value={String(topics.length)} />
        <SummaryCard
          label="Time studied"
          value={formatMinutes(topics.reduce((total, topic) => total + topic.total_time_minutes, 0))}
        />
      </div>

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
          <label className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647f9f]" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search topics, descriptions, and learning goals"
              aria-label="Search learning topics"
              className={`${inputClass} pl-9`}
            />
          </label>
          <select
            value={subjectFilter}
            onChange={(event) => setSubjectFilter(event.target.value)}
            aria-label="Filter by subject"
            className={filterClass}
          >
            <option value="all">All subjects</option>
            <option value="unassigned">Unassigned</option>
            {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
          </select>
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            aria-label="Filter by status"
            className={filterClass}
          >
            <option value="all">All statuses</option>
            {statuses.map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
          <Button onClick={() => { setModalError(null); setDuplicateSubject(null); setSubjectName(""); setSubjectModalOpen(true); }} variant="outline">
            <Plus className="h-4 w-4" /> Add subject
          </Button>
          <Button onClick={() => openCreateTopic()}>
            <Plus className="h-4 w-4" /> Add topic
          </Button>
        </CardContent>
      </Card>

      {subjects.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">Your subjects</h2>
              <p className="mt-1 text-xs text-[#8ba2be]">All subjects saved to your account, with topic completion progress.</p>
            </div>
            <span className="text-xs text-[#8ba2be]">{subjects.length} subject{subjects.length === 1 ? "" : "s"}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {subjects.map((subject) => {
              const subjectTopics = topics.filter((topic) => topic.subject_id === subject.id);
              const completedCount = subjectTopics.filter((topic) => topic.status === "Completed").length;
              const percent = subjectTopics.length ? Math.round((completedCount / subjectTopics.length) * 100) : 0;
              return (
                <Card key={subject.id}>
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-white">{subject.name}</p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <Badge variant="default">{subject.category}</Badge>
                          {subject.is_archived && <Badge variant="amber">Archived</Badge>}
                        </div>
                        <p className="mt-1 text-xs text-[#8ba2be]">
                          {subjectTopics.length
                            ? `${completedCount} of ${subjectTopics.length} topics completed`
                            : "No topics yet"}
                        </p>
                      </div>
                      <span className="text-sm font-semibold text-teal-300">{percent}%</span>
                    </div>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#1c324f]">
                      <div className="h-full rounded-full bg-teal-400 transition-[width]" style={{ width: `${percent}%` }} />
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="mt-2"
                      onClick={() => showAllSubjectTopics(subject.id)}
                    >
                      View topics
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>
      )}

      {topics.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-5 w-5" />}
          title="Your learning library is empty"
          description="Add a subject and your first topic to start tracking learning goals, progress, dates, and actual study time."
          action={<Button onClick={() => openCreateTopic()}><Plus className="h-4 w-4" /> Add your first topic</Button>}
        />
      ) : filteredTopics.length === 0 ? (
        <EmptyState
          icon={<Search className="h-5 w-5" />}
          title="No topics match these filters"
          description="Try a different search term, subject, or status."
        />
      ) : (
        <div className="space-y-5">
          {groupedTopics.filter((group) => group.topics.length > 0).map(({ subject, topics: subjectTopics }) => {
            const subjectTopicCount = topics.filter((topic) => topic.subject_id === subject.id).length;
            const isFiltered = subjectTopics.length !== subjectTopicCount;
            return (
              <section key={subject.id} className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-white">{subject.name}</h2>
                  <span className="text-xs text-[#8ba2be]">
                    {subjectTopics.length}{isFiltered ? ` of ${subjectTopicCount}` : ""} topic{(isFiltered ? subjectTopicCount : subjectTopics.length) === 1 ? "" : "s"}
                    {isFiltered ? " shown" : ""}
                  </span>
                </div>
                <div className="grid gap-3 lg:grid-cols-2">
                  {subjectTopics.map((topic) => (
                    <TopicCard
                      key={topic.id}
                      topic={topic}
                      onEdit={openEditTopic}
                      onDelete={(item) => { setModalError(null); setDeletingTopic(item); }}
                      busy={busy}
                    />
                  ))}
                </div>
              </section>
            );
          })}
          {unassignedTopics.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-white">Unassigned topics</h2>
              <div className="grid gap-3 lg:grid-cols-2">
                {unassignedTopics.map((topic) => (
                  <TopicCard key={topic.id} topic={topic} onEdit={openEditTopic} onDelete={(item) => { setModalError(null); setDeletingTopic(item); }} busy={busy} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {topicEditor && (
        <Modal
          title={topicEditor.topic ? "Edit learning topic" : "Add learning topic"}
          onClose={() => { if (!busy) { setTopicEditor(null); setModalError(null); } }}
        >
          <form onSubmit={saveTopic} className="space-y-3">
            {modalError && <ModalError>{modalError}</ModalError>}
            <Field label="Topic name">
              <input required value={topicEditor.form.name} onChange={(event) => updateTopicForm(setTopicEditor, "name", event.target.value)} className={inputClass} />
            </Field>
            <Field label="Subject">
              <select value={topicEditor.form.subjectId} onChange={(event) => updateTopicForm(setTopicEditor, "subjectId", event.target.value)} className={inputClass}>
                <option value="">Unassigned</option>
                {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
              </select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Status">
                <select
                  value={topicEditor.form.status}
                  onChange={(event) => {
                    const status = event.target.value as Topic["status"];
                    setTopicEditor((current) => {
                      if (!current) return current;
                      const started = status !== "Not Started" && !current.form.dateStarted
                        ? getTodayString()
                        : current.form.dateStarted;
                      return {
                        ...current,
                        form: {
                          ...current.form,
                          status,
                          dateStarted: started,
                          dateCompleted: status === "Completed"
                            ? current.form.dateCompleted || getTodayString()
                            : "",
                        },
                      };
                    });
                  }}
                  className={inputClass}
                >
                  {statuses.map((status) => <option key={status} value={status}>{status}</option>)}
                </select>
              </Field>
              <Field label="Difficulty">
                <select value={topicEditor.form.difficulty} onChange={(event) => updateTopicForm(setTopicEditor, "difficulty", event.target.value as DifficultyLevel)} className={inputClass}>
                  {DIFFICULTIES.map((difficulty) => <option key={difficulty}>{difficulty}</option>)}
                </select>
              </Field>
              <Field label="Learning start date">
                <input type="date" value={topicEditor.form.dateStarted} onChange={(event) => updateTopicForm(setTopicEditor, "dateStarted", event.target.value)} className={inputClass} />
              </Field>
              <Field label="Completion date">
                <input type="date" value={topicEditor.form.dateCompleted} onChange={(event) => updateTopicForm(setTopicEditor, "dateCompleted", event.target.value)} className={inputClass} />
              </Field>
            </div>
            <Field label="Actual study time (minutes)">
              <input type="number" min={0} step={1} value={topicEditor.form.totalTimeMinutes} onChange={(event) => updateTopicForm(setTopicEditor, "totalTimeMinutes", Number(event.target.value))} className={inputClass} />
            </Field>
            <Field label="Description">
              <textarea rows={2} value={topicEditor.form.description} onChange={(event) => updateTopicForm(setTopicEditor, "description", event.target.value)} className={inputClass} />
            </Field>
            <Field label="Personal learning goal">
              <textarea rows={2} value={topicEditor.form.learningObjective} onChange={(event) => updateTopicForm(setTopicEditor, "learningObjective", event.target.value)} className={inputClass} />
            </Field>
            <div className="flex justify-end gap-2 border-t border-[#1c324f] pt-3">
              <Button type="button" variant="ghost" onClick={() => { setTopicEditor(null); setModalError(null); }} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{topicEditor.topic ? "Save changes" : "Add topic"}</Button>
            </div>
          </form>
        </Modal>
      )}

      {subjectModalOpen && (
        <Modal title="Add a subject" onClose={() => { if (!busy) { setSubjectModalOpen(false); setModalError(null); setDuplicateSubject(null); } }}>
          <form onSubmit={addSubject} className="space-y-3">
            {modalError && <ModalError>{modalError}</ModalError>}
            {duplicateSubject && (
              <div className="rounded-lg border border-[#29466b] bg-[#0b1829] p-3">
                <p className="text-xs text-[#8ba2be]">
                  Existing subject: <span className="font-semibold text-white">{duplicateSubject.name}</span>
                  {duplicateSubject.is_archived ? " (archived)" : ""}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => viewExistingSubject(duplicateSubject)}>
                    View existing subject
                  </Button>
                  <Button type="button" size="sm" onClick={() => addTopicToExistingSubject(duplicateSubject)}>
                    Add topic to this subject
                  </Button>
                </div>
              </div>
            )}
            <Field label="Subject name">
              <input
                autoFocus
                required
                value={subjectName}
                onChange={(event) => {
                  setSubjectName(event.target.value);
                  setDuplicateSubject(null);
                  setModalError(null);
                }}
                className={inputClass}
                placeholder="e.g. Computer Networks"
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => { setSubjectModalOpen(false); setModalError(null); setDuplicateSubject(null); }} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Add subject</Button>
            </div>
          </form>
        </Modal>
      )}

      {deletingTopic && (
        <Modal title="Delete learning topic?" onClose={() => { if (!busy) { setDeletingTopic(null); setModalError(null); } }}>
          {modalError && <ModalError>{modalError}</ModalError>}
          <p className="text-sm leading-relaxed text-[#8ba2be]">
            Delete <strong className="text-white">{deletingTopic.name}</strong>? Related planner tasks, video links, notes, and resources keep their records; their topic reference is cleared by the existing foreign keys. Revisions for this topic are deleted by the existing schema.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => { setDeletingTopic(null); setModalError(null); }} disabled={busy}>Cancel</Button>
            <Button variant="danger" onClick={deleteTopic} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Delete topic</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function updateTopicForm<K extends keyof TopicForm>(
  setter: Dispatch<SetStateAction<{ topic: Topic | null; form: TopicForm } | null>>,
  key: K,
  value: TopicForm[K]
) {
  setter((current) => current ? { ...current, form: { ...current.form, [key]: value } } : current);
}

function TopicCard({
  topic,
  onEdit,
  onDelete,
  busy,
}: {
  topic: Topic;
  onEdit: (topic: Topic) => void;
  onDelete: (topic: Topic) => void;
  busy: boolean;
}) {
  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h3 className="break-words text-sm font-semibold text-white">{topic.name}</h3>
            <div className="flex flex-wrap gap-1.5">
              <Badge variant={statusVariant(topic.status)}>{topic.status}</Badge>
              <Badge variant="default">{topic.difficulty}</Badge>
            </div>
          </div>
          <div className="flex shrink-0 gap-1">
            <Button variant="ghost" size="sm" onClick={() => onEdit(topic)} disabled={busy}>Edit</Button>
            <Button variant="ghost" size="sm" className="text-rose-300 hover:text-rose-200" onClick={() => onDelete(topic)} disabled={busy} aria-label={`Delete ${topic.name}`}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
        {topic.description && <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#8ba2be]">{topic.description}</p>}
        {topic.learning_objective && (
          <div className="rounded-lg border border-[#1c324f] bg-[#0b1829] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#647f9f]">Learning goal</p>
            <p className="mt-1 whitespace-pre-wrap text-xs text-slate-200">{topic.learning_objective}</p>
          </div>
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#8ba2be]">
          <span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3 text-teal-300" />{formatMinutes(topic.total_time_minutes)}</span>
          {topic.date_started && <span>Started {formatDisplayDate(topic.date_started)}</span>}
          {topic.date_completed && <span>Completed {formatDisplayDate(topic.date_completed)}</span>}
        </div>
      </CardContent>
    </Card>
  );
}

const inputClass = "h-10 w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white focus:border-teal-400 focus:outline-none";
const filterClass = "h-10 rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white focus:border-teal-400 focus:outline-none";

function SummaryCard({ label, value }: { label: string; value: string }) {
  return <Card><CardContent className="p-4"><p className="text-xs text-[#8ba2be]">{label}</p><p className="mt-1 text-xl font-semibold text-white">{value}</p></CardContent></Card>;
}

function Notice({ kind, children, onDismiss }: { kind: "error" | "success"; children: ReactNode; onDismiss?: () => void }) {
  const isSuccess = kind === "success";
  return (
    <div role={isSuccess ? "status" : "alert"} className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${isSuccess ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200" : "border-rose-500/35 bg-rose-500/10 text-rose-200"}`}>
      <span className="flex items-start gap-2"><AlertCircle className={`mt-0.5 h-4 w-4 shrink-0 ${isSuccess ? "text-emerald-400" : "text-rose-400"}`} />{children}</span>
      {onDismiss && <button type="button" onClick={onDismiss} aria-label="Dismiss message"><X className="h-4 w-4" /></button>}
    </div>
  );
}

function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div role="dialog" aria-modal="true" aria-label={title} className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#1c324f] bg-[#0f2036] p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between border-b border-[#1c324f] pb-3">
          <h2 className="text-base font-semibold text-white">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close dialog" className="rounded p-1 text-[#8ba2be] hover:bg-[#142944]"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-300">{label}</span>{children}</label>;
}

function ModalError({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">{children}</p>;
}
