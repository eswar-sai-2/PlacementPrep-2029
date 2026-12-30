"use client";

import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { createClient } from "@/lib/supabase/client";
import { formatSupabaseError } from "@/lib/supabase/errors";
import { getTodayString } from "@/lib/utils/dates";
import type { Revision, RevisionStatus, Subject, Topic } from "@/types/database";

interface RevisionTrackerProps {
  isConfigured: boolean;
  userId: string | null;
  initialRevisions: Revision[];
  subjects: Subject[];
  topics: Topic[];
  intervals: number[];
  initialError: string | null;
}

interface RevisionForm {
  topicId: string;
  subjectId: string;
  revisionNumber: number;
  scheduledDate: string;
  durationMinutes: number;
  status: RevisionStatus;
  completedDate: string;
  notes: string;
}

const STATUSES: RevisionStatus[] = ["Scheduled", "Completed", "Skipped", "Needs Another Review"];

export function RevisionTrackerClient({
  isConfigured,
  userId,
  initialRevisions,
  subjects,
  topics,
  intervals,
  initialError,
}: RevisionTrackerProps) {
  const router = useRouter();
  const today = getTodayString();
  const [revisions, setRevisions] = useState(initialRevisions);
  const [error, setError] = useState(initialError);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<"all" | "today" | "upcoming" | "overdue" | "completed">("all");
  const [editor, setEditor] = useState<{ revision: Revision | null; form: RevisionForm } | null>(null);
  const [deleting, setDeleting] = useState<Revision | null>(null);
  const subjectNames = useMemo(() => new Map(subjects.map((subject) => [subject.id, subject.name])), [subjects]);
  const topicNames = useMemo(() => new Map(topics.map((topic) => [topic.id, topic.name])), [topics]);

  const filtered = useMemo(() => revisions.filter((revision) => {
    if (filter === "today") return revision.scheduled_date === today && revision.status !== "Completed";
    if (filter === "upcoming") return revision.scheduled_date > today && revision.status !== "Completed";
    if (filter === "overdue") return revision.scheduled_date < today && revision.status !== "Completed";
    if (filter === "completed") return revision.status === "Completed";
    return true;
  }).sort((left, right) => left.scheduled_date.localeCompare(right.scheduled_date)), [revisions, filter, today]);

  const completed = revisions.filter((revision) => revision.status === "Completed").length;
  const overdue = revisions.filter((revision) => revision.scheduled_date < today && revision.status !== "Completed").length;
  const pending = revisions.filter((revision) => revision.status !== "Completed").length;

  async function authenticatedClient() {
    const supabase = createClient();
    if (!supabase) throw new Error("Supabase is not configured.");
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user || user.id !== userId) throw new Error(authError?.message ?? "Your session changed. Sign in again.");
    return { supabase, user };
  }

  function openCreate() {
    setError(null);
    setEditor({
      revision: null,
      form: { topicId: "", subjectId: "", revisionNumber: 1, scheduledDate: today, durationMinutes: 30, status: "Scheduled", completedDate: "", notes: "" },
    });
  }

  function openEdit(revision: Revision) {
    setError(null);
    setEditor({
      revision,
      form: {
        topicId: revision.topic_id,
        subjectId: revision.subject_id ?? "",
        revisionNumber: revision.revision_number,
        scheduledDate: revision.scheduled_date,
        durationMinutes: revision.duration_minutes,
        status: revision.status,
        completedDate: revision.completed_date ?? "",
        notes: revision.notes,
      },
    });
  }

  async function saveRevision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    const form = editor.form;
    const topic = topics.find((item) => item.id === form.topicId);
    if (!topic) {
      setError("Select a learning topic.");
      return;
    }
    if (!Number.isInteger(form.revisionNumber) || form.revisionNumber < 1) {
      setError("Revision number must be at least 1.");
      return;
    }
    if (!Number.isInteger(form.durationMinutes) || form.durationMinutes < 0) {
      setError("Duration must be a non-negative whole number.");
      return;
    }
    if (form.status === "Completed" && !form.completedDate) {
      form.completedDate = today;
    }
    if (form.status !== "Completed" && form.completedDate) {
      setError("Clear the completion date unless the revision is completed.");
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await authenticatedClient();
      const values = {
        topic_id: form.topicId,
        subject_id: topic.subject_id,
        revision_number: form.revisionNumber,
        scheduled_date: form.scheduledDate,
        duration_minutes: form.durationMinutes,
        status: form.status,
        completed_date: form.status === "Completed" ? form.completedDate : null,
        notes: form.notes.trim(),
      };
      let saved: Revision;
      if (editor.revision) {
        const { data, error: updateError } = await supabase.from("revisions").update(values).eq("id", editor.revision.id).eq("user_id", user.id).select("*").single();
        if (updateError) throw new Error(formatSupabaseError(updateError));
        saved = data as Revision;
      } else {
        const { data, error: insertError } = await supabase.from("revisions").insert({ ...values, user_id: user.id }).select("*").single();
        if (insertError) throw new Error(formatSupabaseError(insertError));
        saved = data as Revision;
      }
      setRevisions((current) => editor.revision ? current.map((revision) => revision.id === saved.id ? saved : revision) : [saved, ...current]);
      setEditor(null);
      setSuccess(editor.revision ? "Revision updated." : "Revision scheduled.");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the revision.");
    } finally {
      setBusy(false);
    }
  }

  async function setComplete(revision: Revision) {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await authenticatedClient();
      const { data, error: updateError } = await supabase.from("revisions").update({ status: "Completed", completed_date: today }).eq("id", revision.id).eq("user_id", user.id).select("*").single();
      if (updateError) throw new Error(formatSupabaseError(updateError));
      setRevisions((current) => current.map((item) => item.id === revision.id ? data as Revision : item));
      setSuccess("Revision marked completed.");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not complete the revision.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteRevision() {
    if (!deleting) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await authenticatedClient();
      const { data, error: deleteError } = await supabase.from("revisions").delete().eq("id", deleting.id).eq("user_id", user.id).select("id").single();
      if (deleteError) throw new Error(formatSupabaseError(deleteError));
      setRevisions((current) => current.filter((revision) => revision.id !== data.id));
      setDeleting(null);
      setSuccess("Revision deleted.");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete the revision.");
    } finally {
      setBusy(false);
    }
  }

  if (!isConfigured) return <EmptyState icon={<RotateCcw className="h-5 w-5" />} title="Supabase setup required" description="Connect Supabase to save revision records." action={<Link className="text-sm text-teal-300 underline" href="/settings#supabase-setup">Open setup</Link>} />;
  if (!userId) return <EmptyState icon={<AlertCircle className="h-5 w-5 text-amber-400" />} title="Sign in to view revisions" description="Revision records are private to your authenticated account." action={<Link className="text-sm text-teal-300 underline" href="/login?redirectedFrom=/revisions">Sign in</Link>} />;

  return (
    <div className="space-y-5">
      {error && <Notice kind="error" onDismiss={() => setError(null)}>{error}</Notice>}
      {success && <Notice kind="success" onDismiss={() => setSuccess(null)}>{success}</Notice>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Summary label="Completed" value={String(completed)} />
        <Summary label="Pending" value={String(pending)} />
        <Summary label="Overdue" value={String(overdue)} />
      </div>
      <Card>
        <CardHeader><CardTitle>Revision schedule</CardTitle><CardDescription>Suggested intervals: {intervals.length ? intervals.join(", ") : "1, 3, 7, 14, 30"} days</CardDescription></CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(["all", "today", "upcoming", "overdue", "completed"] as const).map((item) => (
              <button key={item} type="button" onClick={() => setFilter(item)} className={`rounded-lg border px-3 py-2 text-xs ${filter === item ? "border-teal-400/50 bg-teal-500/15 text-teal-200" : "border-[#29466b] text-slate-300"}`}>
                {item[0].toUpperCase() + item.slice(1)}
              </button>
            ))}
          </div>
          <Button onClick={openCreate} disabled={topics.length === 0}><Plus className="h-4 w-4" /> Schedule revision</Button>
        </CardContent>
      </Card>
      {revisions.length === 0 ? (
        <EmptyState icon={<RotateCcw className="h-5 w-5" />} title="No revisions scheduled" description="Schedule a revision for one of your learning topics." action={<Button onClick={openCreate} disabled={topics.length === 0}><Plus className="h-4 w-4" /> Schedule revision</Button>} />
      ) : filtered.length === 0 ? (
        <EmptyState icon={<CheckCircle2 className="h-5 w-5" />} title="No revisions in this view" description="Choose another revision filter." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((revision) => (
            <Card key={revision.id}>
              <CardContent className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><h3 className="truncate text-sm font-semibold text-white">{topicNames.get(revision.topic_id) ?? "Learning topic"}</h3><p className="mt-1 text-[11px] text-[#8ba2be]">{revision.subject_id ? subjectNames.get(revision.subject_id) ?? "Subject" : "Unassigned"} · Review #{revision.revision_number}</p></div>
                  <Badge variant={revision.status === "Completed" ? "emerald" : revision.status === "Needs Another Review" ? "rose" : revision.status === "Skipped" ? "amber" : "default"}>{revision.status}</Badge>
                </div>
                <p className="text-xs text-slate-300">Scheduled {revision.scheduled_date}{revision.scheduled_date < today && revision.status !== "Completed" ? " · Overdue" : ""}</p>
                {revision.completed_date && <p className="text-xs text-emerald-300">Completed {revision.completed_date}</p>}
                {revision.notes && <p className="line-clamp-3 whitespace-pre-wrap text-xs text-[#8ba2be]">{revision.notes}</p>}
                <div className="flex flex-wrap justify-end gap-1 border-t border-[#1c324f] pt-3">
                  {revision.status !== "Completed" && <Button variant="outline" size="sm" onClick={() => setComplete(revision)} disabled={busy}><CheckCircle2 className="h-4 w-4" /> Complete</Button>}
                  <Button variant="ghost" size="icon" onClick={() => openEdit(revision)} disabled={busy} aria-label="Edit revision"><Pencil className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="icon" className="text-rose-300" onClick={() => setDeleting(revision)} disabled={busy} aria-label="Delete revision"><Trash2 className="h-4 w-4" /></Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {editor && (
        <Modal title={editor.revision ? "Edit revision" : "Schedule revision"} onClose={() => !busy && setEditor(null)}>
          <form onSubmit={saveRevision} className="space-y-3">
            {error && <ModalError>{error}</ModalError>}
            <Field label="Learning topic"><select required value={editor.form.topicId} onChange={(event) => { const topic = topics.find((item) => item.id === event.target.value); setEditor((current) => current && ({ ...current, form: { ...current.form, topicId: event.target.value, subjectId: topic?.subject_id ?? "" } })); }} className={inputClass}><option value="">Select a topic</option>{topics.map((topic) => <option key={topic.id} value={topic.id}>{subjectNames.get(topic.subject_id ?? "") ? `${subjectNames.get(topic.subject_id ?? "")} · ` : ""}{topic.name}</option>)}</select></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Revision number"><input type="number" min={1} value={editor.form.revisionNumber} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, revisionNumber: Number(event.target.value) } }))} className={inputClass} /></Field>
              <Field label="Scheduled date"><input type="date" required value={editor.form.scheduledDate} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, scheduledDate: event.target.value } }))} className={inputClass} /></Field>
              <Field label="Duration minutes"><input type="number" min={0} step={1} value={editor.form.durationMinutes} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, durationMinutes: Number(event.target.value) } }))} className={inputClass} /></Field>
              <Field label="Status"><select value={editor.form.status} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, status: event.target.value as RevisionStatus, completedDate: event.target.value === "Completed" ? current.form.completedDate || today : "" } }))} className={inputClass}>{STATUSES.map((status) => <option key={status}>{status}</option>)}</select></Field>
              {editor.form.status === "Completed" && <Field label="Completed date"><input type="date" value={editor.form.completedDate} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, completedDate: event.target.value } }))} className={inputClass} /></Field>}
            </div>
            <Field label="Notes"><textarea rows={3} value={editor.form.notes} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, notes: event.target.value } }))} className={inputClass} /></Field>
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setEditor(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Save revision</Button></div>
          </form>
        </Modal>
      )}
      {deleting && (
        <Modal title="Delete revision?" onClose={() => !busy && setDeleting(null)}>
          {error && <ModalError>{error}</ModalError>}
          <p className="text-sm text-[#8ba2be]">Delete this revision for <strong className="text-white">{topicNames.get(deleting.topic_id) ?? "the topic"}</strong>? This cannot be undone.</p>
          <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={() => setDeleting(null)} disabled={busy}>Cancel</Button><Button variant="danger" onClick={deleteRevision} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Delete</Button></div>
        </Modal>
      )}
    </div>
  );
}

function Summary({ label, value }: { label: string; value: string }) { return <Card><CardContent className="p-4"><p className="text-xs text-[#8ba2be]">{label}</p><p className="mt-1 text-xl font-semibold text-white">{value}</p></CardContent></Card>; }
function Notice({ kind, children, onDismiss }: { kind: "error" | "success"; children: ReactNode; onDismiss: () => void }) { const success = kind === "success"; return <div role={success ? "status" : "alert"} className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${success ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200" : "border-rose-500/35 bg-rose-500/10 text-rose-200"}`}><span>{children}</span><button type="button" onClick={onDismiss}><X className="h-4 w-4" /></button></div>; }
function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) { return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"><div role="dialog" aria-modal="true" aria-label={title} className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#1c324f] bg-[#0f2036] p-5"><div className="mb-4 flex items-center justify-between border-b border-[#1c324f] pb-3"><h2 className="text-base font-semibold text-white">{title}</h2><button type="button" onClick={onClose} className="text-[#8ba2be]"><X className="h-4 w-4" /></button></div>{children}</div></div>; }
function ModalError({ children }: { children: ReactNode }) { return <p role="alert" className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">{children}</p>; }
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-300">{label}</span>{children}</label>; }
const inputClass = "h-10 w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white focus:border-teal-400 focus:outline-none";
