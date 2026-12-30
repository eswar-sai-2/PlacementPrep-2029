"use client";

import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ClipboardCheck,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { createClient } from "@/lib/supabase/client";
import { formatSupabaseError } from "@/lib/supabase/errors";
import type { Subject, TestResult, TestType, Topic } from "@/types/database";

interface TestResultsClientProps {
  isConfigured: boolean;
  userId: string | null;
  initialTests: TestResult[];
  subjects: Subject[];
  topics: Topic[];
  initialError: string | null;
}

interface TestForm {
  testName: string;
  subjectId: string;
  topicId: string;
  testType: TestType;
  testDate: string;
  marksObtained: string;
  totalMarks: string;
  syllabusCovered: string;
  remarks: string;
  notes: string;
}

const TEST_TYPES: TestType[] = [
  "Weekly Test",
  "DSA Assessment",
  "Python Assessment",
  "SQL Assessment",
  "Aptitude Test",
  "Mock Interview",
  "Coding Contest",
  "Other",
];

function emptyForm(): TestForm {
  return {
    testName: "",
    subjectId: "",
    topicId: "",
    testType: "Weekly Test",
    testDate: new Date().toISOString().slice(0, 10),
    marksObtained: "",
    totalMarks: "",
    syllabusCovered: "",
    remarks: "",
    notes: "",
  };
}

export function TestResultsClient({
  isConfigured,
  userId,
  initialTests,
  subjects,
  topics,
  initialError,
}: TestResultsClientProps) {
  const router = useRouter();
  const [tests, setTests] = useState(initialTests);
  const [error, setError] = useState(initialError);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [editor, setEditor] = useState<{ test: TestResult | null; form: TestForm } | null>(null);
  const [deleting, setDeleting] = useState<TestResult | null>(null);
  const subjectNames = useMemo(() => new Map(subjects.map((subject) => [subject.id, subject.name])), [subjects]);

  const filteredTests = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return tests
      .filter((test) => subjectFilter === "all" || test.subject_id === subjectFilter)
      .filter((test) => !needle || [test.test_name, test.syllabus_covered, test.remarks, test.notes].some((value) => value.toLocaleLowerCase().includes(needle)))
      .sort((left, right) => right.test_date.localeCompare(left.test_date));
  }, [tests, search, subjectFilter]);

  const average = tests.length ? tests.reduce((total, test) => total + test.percentage, 0) / tests.length : null;
  const best = tests.length ? Math.max(...tests.map((test) => test.percentage)) : null;

  async function authenticatedClient() {
    const supabase = createClient();
    if (!supabase) throw new Error("Supabase is not configured.");
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user || user.id !== userId) throw new Error(authError?.message ?? "Your session changed. Sign in again.");
    return { supabase, user };
  }

  function openCreate() {
    setError(null);
    setEditor({ test: null, form: emptyForm() });
  }

  function openEdit(test: TestResult) {
    setError(null);
    setEditor({
      test,
      form: {
        testName: test.test_name,
        subjectId: test.subject_id ?? "",
        topicId: test.topic_id ?? "",
        testType: test.test_type,
        testDate: test.test_date,
        marksObtained: String(test.marks_obtained),
        totalMarks: String(test.total_marks),
        syllabusCovered: test.syllabus_covered,
        remarks: test.remarks,
        notes: test.notes,
      },
    });
  }

  async function saveTest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    const name = editor.form.testName.trim();
    const marks = Number(editor.form.marksObtained);
    const total = Number(editor.form.totalMarks);
    if (!name) {
      setError("Enter a test name.");
      return;
    }
    if (!Number.isFinite(marks) || !Number.isFinite(total) || marks < 0 || total <= 0 || marks > total) {
      setError("Marks must be valid, at least zero, and marks obtained cannot exceed total marks.");
      return;
    }
    if (editor.form.topicId && !topics.some((topic) => topic.id === editor.form.topicId && topic.subject_id === (editor.form.subjectId || null))) {
      setError("Choose a topic that belongs to the selected subject.");
      return;
    }

    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await authenticatedClient();
      const values = {
        test_name: name,
        subject_id: editor.form.subjectId || null,
        topic_id: editor.form.topicId || null,
        test_type: editor.form.testType,
        test_date: editor.form.testDate,
        marks_obtained: marks,
        total_marks: total,
        syllabus_covered: editor.form.syllabusCovered.trim(),
        remarks: editor.form.remarks.trim(),
        notes: editor.form.notes.trim(),
      };
      let saved: TestResult;
      if (editor.test) {
        const { data, error: updateError } = await supabase.from("test_results").update(values).eq("id", editor.test.id).eq("user_id", user.id).select("*").single();
        if (updateError) throw new Error(formatSupabaseError(updateError));
        saved = data as TestResult;
      } else {
        const { data, error: insertError } = await supabase.from("test_results").insert({ ...values, user_id: user.id }).select("*").single();
        if (insertError) throw new Error(formatSupabaseError(insertError));
        saved = data as TestResult;
      }
      setTests((current) => editor.test ? current.map((test) => test.id === saved.id ? saved : test) : [saved, ...current]);
      setEditor(null);
      setSuccess(editor.test ? `Updated "${saved.test_name}".` : `Added "${saved.test_name}".`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the test.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteTest() {
    if (!deleting) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await authenticatedClient();
      const { data, error: deleteError } = await supabase.from("test_results").delete().eq("id", deleting.id).eq("user_id", user.id).select("id").single();
      if (deleteError) throw new Error(formatSupabaseError(deleteError));
      setTests((current) => current.filter((test) => test.id !== data.id));
      setDeleting(null);
      setSuccess(`Deleted "${deleting.test_name}".`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete the test.");
    } finally {
      setBusy(false);
    }
  }

  if (!isConfigured) return <EmptyState icon={<ClipboardCheck className="h-5 w-5" />} title="Supabase setup required" description="Connect Supabase to save test records." action={<Link className="text-sm text-teal-300 underline" href="/settings#supabase-setup">Open setup</Link>} />;
  if (!userId) return <EmptyState icon={<AlertCircle className="h-5 w-5 text-amber-400" />} title="Sign in to view test results" description="Test records are private to your authenticated account." action={<Link className="text-sm text-teal-300 underline" href="/login?redirectedFrom=/marks">Sign in</Link>} />;

  const availableTopics = topics.filter((topic) => topic.subject_id === editor?.form.subjectId);

  return (
    <div className="space-y-5">
      {error && <Notice kind="error" onDismiss={() => setError(null)}>{error}</Notice>}
      {success && <Notice kind="success" onDismiss={() => setSuccess(null)}>{success}</Notice>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Summary label="Tests taken" value={String(tests.length)} />
        <Summary label="Average" value={average === null ? "—" : `${average.toFixed(1)}%`} />
        <Summary label="Best score" value={best === null ? "—" : `${best.toFixed(1)}%`} />
      </div>
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row">
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search test name or notes" aria-label="Search tests" className={`${inputClass} flex-1`} />
          <select value={subjectFilter} onChange={(event) => setSubjectFilter(event.target.value)} aria-label="Filter tests by subject" className={inputClass}>
            <option value="all">All subjects</option>
            {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
          </select>
          <Button onClick={openCreate}><Plus className="h-4 w-4" /> Add test</Button>
        </CardContent>
      </Card>
      {tests.length === 0 ? (
        <EmptyState icon={<Trophy className="h-5 w-5" />} title="No test records yet" description="Add your first test to calculate real performance trends." action={<Button onClick={openCreate}><Plus className="h-4 w-4" /> Add test</Button>} />
      ) : filteredTests.length === 0 ? (
        <EmptyState icon={<ClipboardCheck className="h-5 w-5" />} title="No tests match the filters" description="Try another subject or search term." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#1c324f]">
          <table className="w-full min-w-[720px] text-left">
            <thead className="border-b border-[#1c324f] bg-[#0b1829] text-[11px] uppercase tracking-wider text-[#8ba2be]">
              <tr><th className="px-4 py-3">Test</th><th className="px-4 py-3">Subject</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Marks</th><th className="px-4 py-3">Percentage</th><th className="px-4 py-3 text-right">Actions</th></tr>
            </thead>
            <tbody>
              {filteredTests.map((test) => (
                <tr key={test.id} className="border-b border-[#1c324f]/70 text-xs last:border-b-0">
                  <td className="px-4 py-3"><p className="font-medium text-white">{test.test_name}</p><p className="mt-1 text-[11px] text-[#8ba2be]">{test.test_type}</p></td>
                  <td className="px-4 py-3 text-slate-200">{test.subject_id ? subjectNames.get(test.subject_id) ?? "—" : "Unassigned"}</td>
                  <td className="px-4 py-3 text-slate-200">{test.test_date}</td>
                  <td className="px-4 py-3 text-slate-200">{test.marks_obtained} / {test.total_marks}</td>
                  <td className="px-4 py-3"><Badge variant={test.percentage >= 75 ? "emerald" : test.percentage >= 50 ? "amber" : "rose"}>{test.percentage.toFixed(1)}%</Badge></td>
                  <td className="px-4 py-3"><div className="flex justify-end gap-1"><Button variant="ghost" size="icon" onClick={() => openEdit(test)} aria-label={`Edit ${test.test_name}`}><Pencil className="h-4 w-4" /></Button><Button variant="ghost" size="icon" className="text-rose-300" onClick={() => setDeleting(test)} aria-label={`Delete ${test.test_name}`}><Trash2 className="h-4 w-4" /></Button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editor && (
        <Modal title={editor.test ? "Edit test result" : "Add test result"} onClose={() => !busy && setEditor(null)}>
          <form onSubmit={saveTest} className="space-y-3">
            {error && <ModalError>{error}</ModalError>}
            <Field label="Test name"><input required value={editor.form.testName} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, testName: event.target.value } }))} className={inputClass} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Subject"><select value={editor.form.subjectId} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, subjectId: event.target.value, topicId: "" } }))} className={inputClass}><option value="">Unassigned</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></Field>
              <Field label="Topic"><select value={editor.form.topicId} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, topicId: event.target.value } }))} className={inputClass} disabled={!editor.form.subjectId}><option value="">No topic</option>{availableTopics.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}</select></Field>
              <Field label="Test type"><select value={editor.form.testType} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, testType: event.target.value as TestType } }))} className={inputClass}>{TEST_TYPES.map((type) => <option key={type}>{type}</option>)}</select></Field>
              <Field label="Test date"><input type="date" required value={editor.form.testDate} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, testDate: event.target.value } }))} className={inputClass} /></Field>
              <Field label="Marks obtained"><input type="number" min={0} step="0.01" required value={editor.form.marksObtained} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, marksObtained: event.target.value } }))} className={inputClass} /></Field>
              <Field label="Total marks"><input type="number" min={0.01} step="0.01" required value={editor.form.totalMarks} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, totalMarks: event.target.value } }))} className={inputClass} /></Field>
            </div>
            <Field label="Syllabus covered"><textarea rows={2} value={editor.form.syllabusCovered} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, syllabusCovered: event.target.value } }))} className={inputClass} /></Field>
            <Field label="Remarks"><textarea rows={2} value={editor.form.remarks} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, remarks: event.target.value } }))} className={inputClass} /></Field>
            <Field label="Notes"><textarea rows={2} value={editor.form.notes} onChange={(event) => setEditor((current) => current && ({ ...current, form: { ...current.form, notes: event.target.value } }))} className={inputClass} /></Field>
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setEditor(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Save test</Button></div>
          </form>
        </Modal>
      )}
      {deleting && (
        <Modal title="Delete test result?" onClose={() => !busy && setDeleting(null)}>
          {error && <ModalError>{error}</ModalError>}
          <p className="text-sm text-[#8ba2be]">Delete <strong className="text-white">{deleting.test_name}</strong>? This cannot be undone.</p>
          <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={() => setDeleting(null)} disabled={busy}>Cancel</Button><Button variant="danger" onClick={deleteTest} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Delete</Button></div>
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
