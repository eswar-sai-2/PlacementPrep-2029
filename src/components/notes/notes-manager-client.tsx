"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ChevronDown,
  FileText,
  Image as ImageIcon,
  Loader2,
  Pin,
  Plus,
  Search,
  StickyNote,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import type { JSONContent } from "@tiptap/core";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { NoteEditor } from "@/components/notes/note-editor";
import {
  getNoteImagePaths,
  getNotePlainText,
  NOTE_IMAGE_BUCKET,
  noteDocumentToStorage,
  noteDocumentWithSignedUrls,
  parseNoteDocument,
} from "@/lib/notes";
import { createClient } from "@/lib/supabase/client";
import { formatSupabaseError } from "@/lib/supabase/errors";
import { generateUuid } from "@/lib/uuid";
import type { Note, Subject, Topic } from "@/types/database";

interface NotesManagerClientProps {
  isConfigured: boolean;
  userId: string | null;
  initialNotes: Note[];
  initialNoteCount: number;
  initialPinnedNoteCount: number;
  initialRecentlyUpdatedCount: number;
  initialSubjects: Subject[];
  initialTopics: Topic[];
  initialError: string | null;
}

interface NoteDraft {
  title: string;
  subjectId: string;
  topicId: string;
  tags: string[];
  isPinned: boolean;
}

interface EditorState {
  note: Note | null;
  document: JSONContent;
}

interface CleanupIssue {
  id: string;
  noteId: string;
  paths: string[];
  message: string;
}

interface TopicFilterOption {
  id: string;
  label: string;
  topicIds: string[];
}

type SortMode = "updated" | "created" | "alphabetical";
const emptyDocument: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };

export function NotesManagerClient({
  isConfigured,
  userId,
  initialNotes,
  initialNoteCount,
  initialPinnedNoteCount,
  initialRecentlyUpdatedCount,
  initialSubjects,
  initialTopics,
  initialError,
}: NotesManagerClientProps) {
  const operationInProgress = useRef(false);
  const pagingInProgress = useRef(false);
  const [notes, setNotes] = useState(initialNotes);
  const [noteCount, setNoteCount] = useState(initialNoteCount);
  const [pinnedNoteCount, setPinnedNoteCount] = useState(initialPinnedNoteCount);
  const [recentlyUpdatedCount, setRecentlyUpdatedCount] = useState(initialRecentlyUpdatedCount);
  const [hasMoreNotes, setHasMoreNotes] = useState(initialNotes.length < initialNoteCount);
  const [loadingMoreNotes, setLoadingMoreNotes] = useState(false);
  const [paginationError, setPaginationError] = useState<string | null>(null);
  const [subjects, setSubjects] = useState(initialSubjects);
  const [topics, setTopics] = useState(initialTopics);
  const [error, setError] = useState(initialError);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [subjectFilter, setSubjectFilter] = useState<string>("all");
  const [topicFilter, setTopicFilter] = useState<string>("all");
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>("updated");
  const [editorState, setEditorState] = useState<EditorState | null>(null);
  const [editorLoading, setEditorLoading] = useState(false);
  const [deletingNote, setDeletingNote] = useState<Note | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [cleanupIssues, setCleanupIssues] = useState<CleanupIssue[]>([]);

  useEffect(() => {
    setNotes(initialNotes);
    setNoteCount(initialNoteCount);
    setPinnedNoteCount(initialPinnedNoteCount);
    setRecentlyUpdatedCount(initialRecentlyUpdatedCount);
    setHasMoreNotes(initialNotes.length < initialNoteCount);
    setPaginationError(null);
    setSubjects(initialSubjects);
    setTopics(initialTopics);
    setError(initialError);
  }, [initialNotes, initialNoteCount, initialPinnedNoteCount, initialRecentlyUpdatedCount, initialSubjects, initialTopics, initialError]);

  const subjectNames = useMemo(() => new Map(subjects.map((subject) => [subject.id, subject.name])), [subjects]);
  const topicNames = useMemo(() => new Map(topics.map((topic) => [topic.id, topic.name])), [topics]);
  const allTags = useMemo(
    () => [...new Set(notes.flatMap((note) => note.tags))].sort((a, b) => a.localeCompare(b)),
    [notes]
  );
  const topicFilterOptions = useMemo(() => {
    const groups = new Map<string, TopicFilterOption>();
    for (const topic of topics) {
      if (subjectFilter === "unassigned" && topic.subject_id) continue;
      if (subjectFilter !== "all" && subjectFilter !== "unassigned" && topic.subject_id !== subjectFilter) continue;
      const name = topic.name.trim().replace(/\s+/g, " ");
      if (!name) continue;
      const normalizedName = name.toLocaleLowerCase();
      const groupKey = `${topic.subject_id ?? "unassigned"}:${normalizedName}`;
      const existing = groups.get(groupKey);
      if (existing) {
        if (!existing.topicIds.includes(topic.id)) existing.topicIds.push(topic.id);
        continue;
      }
      const subjectName = topic.subject_id ? subjectNames.get(topic.subject_id) : null;
      groups.set(groupKey, {
        id: topic.id,
        label: subjectFilter === "all" ? `${subjectName ?? "Unassigned"} · ${name}` : name,
        topicIds: [topic.id],
      });
    }
    return [...groups.values()].sort((left, right) => left.label.localeCompare(right.label));
  }, [topics, subjectFilter, subjectNames]);
  const selectedTopicOption = topicFilterOptions.find((option) => option.id === topicFilter);

  const filteredNotes = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    const filtered = notes.filter((note) => {
      const matchesSearch = !needle ||
        note.title.toLocaleLowerCase().includes(needle) ||
        getNotePlainText(parseNoteDocument(note.content)).toLocaleLowerCase().includes(needle);
      const matchesSubject = subjectFilter === "all" ||
        (subjectFilter === "unassigned" ? !note.subject_id : note.subject_id === subjectFilter);
      const matchesTopic = topicFilter === "all" ||
        (topicFilter === "unassigned"
          ? !note.topic_id
          : selectedTopicOption?.topicIds.includes(note.topic_id ?? "") ?? false);
      const matchesTag = tagFilter === "all" || note.tags.includes(tagFilter);
      return matchesSearch && matchesSubject && matchesTopic && matchesTag && (!pinnedOnly || note.is_pinned);
    });

    return filtered.sort((left, right) => {
      if (sortMode === "alphabetical") return left.title.localeCompare(right.title);
      const leftDate = sortMode === "created" ? left.created_at : left.updated_at;
      const rightDate = sortMode === "created" ? right.created_at : right.updated_at;
      return new Date(rightDate).getTime() - new Date(leftDate).getTime();
    });
  }, [notes, search, subjectFilter, topicFilter, selectedTopicOption, tagFilter, pinnedOnly, sortMode]);

  const pinnedNotes = filteredNotes.filter((note) => note.is_pinned);
  const otherNotes = filteredNotes.filter((note) => !note.is_pinned);
  const needsCompleteNoteSet =
    search.trim().length > 0 ||
    subjectFilter !== "all" ||
    topicFilter !== "all" ||
    tagFilter !== "all" ||
    pinnedOnly ||
    sortMode !== "updated";

  const getAuthenticatedClient = useCallback(async () => {
    const supabase = createClient();
    if (!supabase) throw new Error("Supabase is not configured. See the setup guide in Settings.");
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user || user.id !== userId) {
      throw new Error(authError?.message ?? "Your session changed. Sign in again and retry.");
    }
    return { supabase, user };
  }, [userId]);

  const loadMoreNotes = useCallback(async (loadAll = false) => {
    if (pagingInProgress.current || operationInProgress.current || !hasMoreNotes) return;
    pagingInProgress.current = true;
    setLoadingMoreNotes(true);
    setPaginationError(null);
    try {
      const { supabase, user } = await getAuthenticatedClient();
      const pageSize = 50;
      let offset = notes.length;
      const loaded: Note[] = [];

      do {
        const { data, error: pageError } = await supabase
          .from("notes")
          .select("id,user_id,subject_id,topic_id,title,content,tags,resource_links,is_pinned,created_at,updated_at")
          .eq("user_id", user.id)
          .order("updated_at", { ascending: false })
          .order("id")
          .range(offset, offset + pageSize - 1);
        if (pageError) throw new Error(formatSupabaseError(pageError));
        const page = (data ?? []) as Note[];
        loaded.push(...page);
        offset += page.length;
        if (!loadAll || page.length < pageSize || offset >= noteCount) break;
      } while (true);

      if (loaded.length > 0) {
        setNotes((current) => {
          const byId = new Map(current.map((note) => [note.id, note]));
          for (const note of loaded) byId.set(note.id, note);
          return [...byId.values()].sort(
            (left, right) => new Date(right.updated_at).getTime() - new Date(left.updated_at).getTime()
          );
        });
      }
      setHasMoreNotes(offset < noteCount);
    } catch (caught) {
      setPaginationError(caught instanceof Error ? caught.message : "Could not load more notes.");
    } finally {
      pagingInProgress.current = false;
      setLoadingMoreNotes(false);
    }
  }, [getAuthenticatedClient, hasMoreNotes, noteCount, notes.length]);

  useEffect(() => {
    if (needsCompleteNoteSet && hasMoreNotes && !loadingMoreNotes && !paginationError) {
      void loadMoreNotes(true);
    }
  }, [hasMoreNotes, loadMoreNotes, loadingMoreNotes, needsCompleteNoteSet, paginationError]);

  function isOwnedNotePath(path: string, ownerId: string, noteId: string) {
    const prefix = `${ownerId}/${noteId}/`;
    return path.startsWith(prefix) && path.split("/").length === 3 && !path.includes("..");
  }

  function registerCleanupIssue(noteId: string, paths: string[], message: string) {
    const id = generateUuid();
    setCleanupIssues((current) => {
      const existing = current.find((issue) => issue.noteId === noteId);
      if (existing) {
        return current.map((issue) => issue.id === existing.id
          ? { ...issue, paths: [...new Set([...issue.paths, ...paths])], message }
          : issue);
      }
      return [...current, { id, noteId, paths, message }];
    });
  }

  async function removeUnreferencedImages(
    supabase: NonNullable<ReturnType<typeof createClient>>,
    ownerId: string,
    noteId: string,
    paths: string[]
  ) {
    const safePaths = [...new Set(paths)].filter((path) => isOwnedNotePath(path, ownerId, noteId));
    if (safePaths.length === 0) return;

    const { data: otherNotes, error: notesError } = await supabase
      .from("notes")
      .select("content")
      .eq("user_id", ownerId)
      .neq("id", noteId);
    if (notesError) throw new Error(`Could not verify image references: ${formatSupabaseError(notesError)}`);

    const references = new Set(
      (otherNotes ?? []).flatMap((note) => getNoteImagePaths(parseNoteDocument(note.content)))
    );
    const removablePaths = safePaths.filter(
      (path) => !references.has(path) && !(otherNotes ?? []).some((note) => note.content.includes(path))
    );
    if (removablePaths.length === 0) return;

    const { error: storageError } = await supabase.storage.from(NOTE_IMAGE_BUCKET).remove(removablePaths);
    if (storageError) throw new Error(`Could not remove unreferenced note images: ${storageError.message}`);
  }

  async function prepareEditorDocument(note: Note) {
    const { supabase, user } = await getAuthenticatedClient();
    const document = parseNoteDocument(note.content);
    const paths = getNoteImagePaths(document);
    for (const path of paths) {
      if (!isOwnedNotePath(path, user.id, note.id)) {
        throw new Error("This note contains an image reference outside its private storage folder.");
      }
    }
    if (!paths.length) return document;

    const { data, error: signingError } = await supabase.storage
      .from(NOTE_IMAGE_BUCKET)
      .createSignedUrls(paths, 60 * 60);
    if (signingError) throw new Error(`Could not load note images: ${signingError.message}`);
    const signedUrls = new Map<string, string>();
    for (const entry of data ?? []) {
      if (typeof entry.path === "string" && typeof entry.signedUrl === "string") {
        signedUrls.set(entry.path, entry.signedUrl);
      }
    }
    if (signedUrls.size !== paths.length) {
      throw new Error("One or more note images could not be opened. Check Storage setup and access policies.");
    }
    return noteDocumentWithSignedUrls(document, signedUrls);
  }

  async function openEditor(note: Note | null = null) {
    setError(null);
    setSuccess(null);
    if (!note) {
      setEditorState({ note: null, document: emptyDocument });
      return;
    }
    setEditorLoading(true);
    try {
      setEditorState({ note, document: await prepareEditorDocument(note) });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not open this note.");
    } finally {
      setEditorLoading(false);
    }
  }

  async function saveNote(
    draft: NoteDraft,
    document: JSONContent,
    pendingFiles: ReadonlyMap<string, File>
  ): Promise<string | null> {
    if (operationInProgress.current) return null;
    operationInProgress.current = true;
    setBusy(true);
    setError(null);
    setSuccess(null);
    let supabase: NonNullable<ReturnType<typeof createClient>> | null = null;
    let ownerId = "";
    let noteId = editorState?.note?.id ?? "";
    const uploadedPaths: string[] = [];

    try {
      const authenticated = await getAuthenticatedClient();
      supabase = authenticated.supabase;
      ownerId = authenticated.user.id;
      noteId ||= generateUuid();

      if (draft.subjectId && !subjects.some((subject) => subject.id === draft.subjectId)) {
        throw new Error("The selected subject is unavailable.");
      }
      if (draft.topicId) {
        const selectedTopic = topics.find((topic) => topic.id === draft.topicId);
        if (!selectedTopic || selectedTopic.subject_id !== (draft.subjectId || null)) {
          throw new Error("Choose a topic that belongs to the selected subject.");
        }
      }

      const uploadedByPendingId = new Map<string, string>();
      for (const [pendingId, file] of pendingFiles) {
        if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
          throw new Error(`Image "${file.name}" is invalid or exceeds 10 MB.`);
        }
        const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
        const path = `${ownerId}/${noteId}/${generateUuid()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from(NOTE_IMAGE_BUCKET)
          .upload(path, file, { cacheControl: "3600", contentType: file.type, upsert: false });
        if (uploadError) throw new Error(`Could not upload "${file.name}": ${uploadError.message}`);
        uploadedPaths.push(path);
        uploadedByPendingId.set(pendingId, path);
      }

      const content = noteDocumentToStorage(document, uploadedByPendingId);
      const storedDocument = parseNoteDocument(content);
      const nextPaths = getNoteImagePaths(storedDocument);
      if (nextPaths.some((path) => !isOwnedNotePath(path, ownerId, noteId))) {
        throw new Error("A note image reference failed the ownership check.");
      }

      const values = {
        title: draft.title,
        subject_id: draft.subjectId || null,
        topic_id: draft.topicId || null,
        content,
        tags: [...new Set(draft.tags.map((tag) => tag.trim()).filter(Boolean))],
        is_pinned: draft.isPinned,
      };

      let savedNote: Note;
      if (editorState?.note) {
        const { data, error: updateError } = await supabase
          .from("notes")
          .update(values)
          .eq("id", editorState.note.id)
          .eq("user_id", ownerId)
          .select("*")
          .single();
        if (updateError) throw new Error(formatSupabaseError(updateError));
        savedNote = data as Note;
      } else {
        const { data, error: insertError } = await supabase
          .from("notes")
          .insert({
            id: noteId,
            user_id: ownerId,
            ...values,
            resource_links: [],
          })
          .select("*")
          .single();
        if (insertError) throw new Error(formatSupabaseError(insertError));
        savedNote = data as Note;
      }

      const previousNote = editorState?.note ?? null;
      const recentCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const previousWasRecent = previousNote !== null &&
        new Date(previousNote.updated_at).getTime() >= recentCutoff;
      const savedIsRecent = new Date(savedNote.updated_at).getTime() >= recentCutoff;
      setNotes((current) => {
        const next = previousNote
          ? current.map((item) => item.id === savedNote.id ? savedNote : item)
          : [savedNote, ...current];
        return next.sort((left, right) => new Date(right.updated_at).getTime() - new Date(left.updated_at).getTime());
      });
      if (!previousNote) setNoteCount((current) => current + 1);
      if (previousNote && previousNote.is_pinned !== savedNote.is_pinned) {
        setPinnedNoteCount((current) => Math.max(0, current + (savedNote.is_pinned ? 1 : -1)));
      } else if (!previousNote && savedNote.is_pinned) {
        setPinnedNoteCount((current) => current + 1);
      }
      if (previousWasRecent !== savedIsRecent) {
        setRecentlyUpdatedCount((current) => Math.max(0, current + (savedIsRecent ? 1 : -1)));
      }
      setEditorState(null);
      setSuccess(editorState?.note ? `Saved changes to "${savedNote.title}".` : `Created "${savedNote.title}".`);

      if (editorState?.note) {
        const previousPaths = getNoteImagePaths(parseNoteDocument(editorState.note.content));
        const removedPaths = previousPaths.filter((path) => !nextPaths.includes(path));
        if (removedPaths.length) {
          try {
            await removeUnreferencedImages(supabase, ownerId, noteId, removedPaths);
          } catch (caught) {
            registerCleanupIssue(
              noteId,
              removedPaths,
              `Note saved, but image cleanup is pending. ${caught instanceof Error ? caught.message : "Retry the cleanup."}`
            );
          }
        }
      }
      return null;
    } catch (caught) {
      let message = caught instanceof Error ? caught.message : "Could not save this note.";
      if (supabase && ownerId && noteId && uploadedPaths.length) {
        try {
          await removeUnreferencedImages(supabase, ownerId, noteId, uploadedPaths);
        } catch (cleanupError) {
          registerCleanupIssue(
            noteId,
            uploadedPaths,
            cleanupError instanceof Error ? cleanupError.message : "Retry the uploaded image cleanup."
          );
          message += ` Uploaded images could not be removed: ${cleanupError instanceof Error ? cleanupError.message : "retry image cleanup."}`;
        }
      }
      setError(message);
      return message;
    } finally {
      operationInProgress.current = false;
      setBusy(false);
    }
  }

  async function togglePin(note: Note) {
    if (operationInProgress.current) return;
    operationInProgress.current = true;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await getAuthenticatedClient();
      const { data, error: updateError } = await supabase
        .from("notes")
        .update({ is_pinned: !note.is_pinned })
        .eq("id", note.id)
        .eq("user_id", user.id)
        .select("*")
        .single();
      if (updateError) throw new Error(formatSupabaseError(updateError));
      setNotes((current) => current.map((item) => item.id === note.id ? data as Note : item)
        .sort((left, right) => new Date(right.updated_at).getTime() - new Date(left.updated_at).getTime()));
      setPinnedNoteCount((current) => Math.max(0, current + (note.is_pinned ? -1 : 1)));
      const recentCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
      if (new Date(note.updated_at).getTime() < recentCutoff && new Date((data as Note).updated_at).getTime() >= recentCutoff) {
        setRecentlyUpdatedCount((current) => current + 1);
      }
      setSuccess(`${note.is_pinned ? "Unpinned" : "Pinned"} "${note.title}".`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update the pin.");
    } finally {
      operationInProgress.current = false;
      setBusy(false);
    }
  }

  async function deleteNote() {
    if (!deletingNote) return;
    if (operationInProgress.current) return;
    operationInProgress.current = true;
    setDeleteError(null);
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await getAuthenticatedClient();
      const { data: storedNote, error: readError } = await supabase
        .from("notes")
        .select("id, content")
        .eq("id", deletingNote.id)
        .eq("user_id", user.id)
        .single();
      if (readError) throw new Error(formatSupabaseError(readError));
      const imagePaths = getNoteImagePaths(parseNoteDocument(storedNote.content));
      if (imagePaths.some((path) => !isOwnedNotePath(path, user.id, deletingNote.id))) {
        throw new Error("The note contains an image reference outside its private storage folder; deletion was stopped.");
      }

      const { data, error: deleteError } = await supabase
        .from("notes")
        .delete()
        .eq("id", deletingNote.id)
        .eq("user_id", user.id)
        .select("id")
        .single();
      if (deleteError) throw new Error(formatSupabaseError(deleteError));
      setNotes((current) => current.filter((note) => note.id !== data.id));
      setNoteCount((current) => Math.max(0, current - 1));
      if (deletingNote.is_pinned) setPinnedNoteCount((current) => Math.max(0, current - 1));
      if (Date.now() - new Date(deletingNote.updated_at).getTime() <= 7 * 24 * 60 * 60 * 1000) {
        setRecentlyUpdatedCount((current) => Math.max(0, current - 1));
      }
      setDeletingNote(null);
      setSuccess(`Deleted "${deletingNote.title}".`);

      if (imagePaths.length) {
        try {
          await removeUnreferencedImages(supabase, user.id, deletingNote.id, imagePaths);
        } catch (caught) {
          registerCleanupIssue(
            deletingNote.id,
            imagePaths,
            `Note deleted, but image cleanup is pending. ${caught instanceof Error ? caught.message : "Retry the cleanup."}`
          );
        }
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not delete this note.";
      setDeleteError(message);
    } finally {
      operationInProgress.current = false;
      setBusy(false);
    }
  }

  async function retryImageCleanup(cleanupIssue: CleanupIssue) {
    if (operationInProgress.current) return;
    operationInProgress.current = true;
    setBusy(true);
    try {
      const { supabase, user } = await getAuthenticatedClient();
      await removeUnreferencedImages(supabase, user.id, cleanupIssue.noteId, cleanupIssue.paths);
      setCleanupIssues((current) => current.filter((issue) => issue.id !== cleanupIssue.id));
      setSuccess("Removed the remaining unreferenced note images.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not retry image cleanup.");
    } finally {
      operationInProgress.current = false;
      setBusy(false);
    }
  }

  if (!isConfigured) {
    return (
      <EmptyState
        icon={<FileText className="h-5 w-5" />}
        title="Supabase credentials required"
        description="Configure Supabase in Settings to create and sync private notes."
        action={<Link className="text-sm text-teal-300 underline" href="/settings#supabase-setup">Open setup guide</Link>}
      />
    );
  }

  if (!userId) {
    return (
      <EmptyState
        icon={<AlertCircle className="h-5 w-5 text-amber-400" />}
        title="Sign in to access My Notes"
        description="Notes, tags, and attached images are private to your authenticated Supabase account."
        action={<Link className="text-sm text-teal-300 underline" href="/login?redirectedFrom=/notes">Sign in</Link>}
      />
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <Notice kind="error" onDismiss={() => setError(null)}>
          <span>{error}</span>
        </Notice>
      )}
      {cleanupIssues.map((issue) => (
        <Notice key={issue.id} kind="error">
          <span>{issue.message}</span>
          <Button variant="outline" size="sm" onClick={() => void retryImageCleanup(issue)} disabled={busy}>Retry image cleanup</Button>
        </Notice>
      ))}
      {success && <Notice kind="success" onDismiss={() => setSuccess(null)}>{success}</Notice>}

      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryCard icon={<StickyNote className="h-4 w-4" />} label="Total notes" value={noteCount.toString()} />
        <SummaryCard icon={<Pin className="h-4 w-4" />} label="Pinned notes" value={pinnedNoteCount.toString()} />
        <SummaryCard icon={<FileText className="h-4 w-4" />} label="Updated in the last 7 days" value={recentlyUpdatedCount.toString()} />
      </div>

      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <label className="relative min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647f9f]" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search title and content" aria-label="Search notes" className={`${inputClass} pl-9`} />
            </label>
            <select value={subjectFilter} onChange={(event) => { setSubjectFilter(event.target.value); setTopicFilter("all"); }} aria-label="Filter by subject" className={inputClass}>
              <option value="all">All subjects</option>
              <option value="unassigned">No subject</option>
              {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
            </select>
            <TopicFilter
              value={topicFilter}
              subjectFilter={subjectFilter}
              options={topicFilterOptions}
              onChange={setTopicFilter}
            />
            <select value={tagFilter} onFocus={() => { if (hasMoreNotes) void loadMoreNotes(true); }} onChange={(event) => setTagFilter(event.target.value)} aria-label="Filter by tag" className={inputClass}>
              <option value="all">All tags</option>
              {allTags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input type="checkbox" checked={pinnedOnly} onChange={(event) => setPinnedOnly(event.target.checked)} className="accent-teal-400" />
                Pinned only
              </label>
              <label className="flex items-center gap-2 text-xs text-[#8ba2be]">
                Sort
                <select value={sortMode} onChange={(event) => setSortMode(event.target.value as SortMode)} aria-label="Sort notes" className={smallSelectClass}>
                  <option value="updated">Recently updated</option>
                  <option value="created">Recently created</option>
                  <option value="alphabetical">Alphabetical</option>
                </select>
              </label>
            </div>
            <Button onClick={() => void openEditor()}><Plus className="h-4 w-4" /> Add New Note</Button>
          </div>
        </CardContent>
      </Card>

      {needsCompleteNoteSet && loadingMoreNotes && (
        <p role="status" className="flex items-center gap-2 text-xs text-[#8ba2be]">
          <Loader2 className="h-4 w-4 animate-spin text-teal-300" />
          Loading saved notes before applying filters…
        </p>
      )}
      {paginationError && (
        <Notice kind="error">
          <span>{paginationError}</span>
          <Button variant="outline" size="sm" onClick={() => void loadMoreNotes(needsCompleteNoteSet)} disabled={loadingMoreNotes}>
            {loadingMoreNotes && <Loader2 className="h-4 w-4 animate-spin" />} Retry
          </Button>
        </Notice>
      )}

      {noteCount === 0 ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title="No notes yet"
          description="Create your first note. Text, formatting, tags, subject links, and private screenshots are saved to Supabase."
          action={<Button onClick={() => void openEditor()}><Plus className="h-4 w-4" /> Add New Note</Button>}
        />
      ) : filteredNotes.length === 0 ? (
        <EmptyState
          icon={<Search className="h-5 w-5" />}
          title="No notes match these filters"
          description="Try a different search, subject, topic, tag, or pin filter."
          action={<Button variant="outline" onClick={() => { setSearch(""); setSubjectFilter("all"); setTopicFilter("all"); setTagFilter("all"); setPinnedOnly(false); }}>Clear filters</Button>}
        />
      ) : (
        <div className="space-y-6">
          {pinnedNotes.length > 0 && (
            <NoteSection
              title="Pinned notes"
              icon={<Pin className="h-4 w-4 text-amber-300" />}
              notes={pinnedNotes}
              subjectNames={subjectNames}
              topicNames={topicNames}
              busy={busy}
              onEdit={(note) => void openEditor(note)}
              onPin={(note) => void togglePin(note)}
              onDelete={(note) => { setDeleteError(null); setDeletingNote(note); }}
            />
          )}
          {otherNotes.length > 0 && (
            <NoteSection
              title={pinnedNotes.length
                ? "Other notes"
                : sortMode === "updated"
                  ? "Recently updated notes"
                  : sortMode === "created"
                    ? "Recently created notes"
                    : "Notes"}
              icon={<FileText className="h-4 w-4 text-teal-300" />}
              notes={otherNotes}
              subjectNames={subjectNames}
              topicNames={topicNames}
              busy={busy}
              onEdit={(note) => void openEditor(note)}
              onPin={(note) => void togglePin(note)}
              onDelete={(note) => { setDeleteError(null); setDeletingNote(note); }}
            />
          )}
        </div>
      )}
      {hasMoreNotes && !needsCompleteNoteSet && (
        <div className="flex flex-col items-center gap-2">
          <p className="text-xs text-[#8ba2be]">Showing {notes.length} of {noteCount} notes.</p>
          <Button variant="outline" onClick={() => void loadMoreNotes(false)} disabled={loadingMoreNotes}>
            {loadingMoreNotes && <Loader2 className="h-4 w-4 animate-spin" />}
            Load more notes
          </Button>
        </div>
      )}

      {editorLoading && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60" role="status">
          <div className="flex items-center gap-3 rounded-xl border border-[#29466b] bg-[#0f2036] px-5 py-4 text-sm text-slate-200">
            <Loader2 className="h-4 w-4 animate-spin text-teal-300" /> Loading note images…
          </div>
        </div>
      )}

      {editorState && (
        <NoteEditor
          key={editorState.note?.id ?? "new-note"}
          note={editorState.note}
          initialDocument={editorState.document}
          subjects={subjects}
          topics={topics}
          busy={busy}
          onClose={() => { if (!busy) setEditorState(null); }}
          onSave={saveNote}
        />
      )}

      {deletingNote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div role="dialog" aria-modal="true" aria-label="Confirm note deletion" className="w-full max-w-md rounded-2xl border border-[#1c324f] bg-[#0f2036] p-5 shadow-2xl">
            {deleteError && <p role="alert" className="mb-4 rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">{deleteError}</p>}
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-rose-500/10 p-2 text-rose-300"><Trash2 className="h-5 w-5" /></div>
              <div>
                <h2 className="text-base font-semibold text-white">Delete note?</h2>
                <p className="mt-2 text-sm leading-relaxed text-[#8ba2be]">
                  Delete <strong className="text-white">{deletingNote.title}</strong>? Its database record will be removed. Only unreferenced images in this note’s own private folder will be cleaned up.
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDeletingNote(null)} disabled={busy}>Cancel</Button>
              <Button variant="danger" onClick={() => void deleteNote()} disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Delete note
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TopicFilter({
  value,
  subjectFilter,
  options,
  onChange,
}: {
  value: string;
  subjectFilter: string;
  options: TopicFilterOption[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const selectedOption = options.find((option) => option.id === value);
  const needsSearch = subjectFilter === "all" || subjectFilter === "unassigned";
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matchingOptions = options.filter((option) => option.label.toLocaleLowerCase().includes(normalizedQuery));
  const shownOptions = matchingOptions.slice(0, 50);
  const buttonLabel = value === "all"
    ? "All topics"
    : value === "unassigned"
      ? "No topic"
      : selectedOption?.label ?? "All topics";

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(event: MouseEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open]);

  function chooseTopic(nextValue: string) {
    onChange(nextValue);
    setOpen(false);
    setQuery("");
  }

  return (
    <div ref={containerRef} className="relative min-w-0">
      <Button
        type="button"
        variant="outline"
        className="h-10 w-full justify-between overflow-hidden"
        onClick={() => { setOpen((current) => !current); setQuery(""); }}
        aria-label="Filter by topic"
        aria-expanded={open}
        aria-haspopup="listbox"
      >
        <span className="truncate">{buttonLabel}</span>
        <ChevronDown className="h-4 w-4 shrink-0" />
      </Button>
      {open && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 rounded-xl border border-[#29466b] bg-[#0b1829] p-2 shadow-xl">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647f9f]" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setOpen(false);
                if (event.key === "Enter" && shownOptions[0]) {
                  event.preventDefault();
                  chooseTopic(shownOptions[0].id);
                }
              }}
              placeholder={needsSearch ? "Search topics (2+ characters)" : "Search this subject's topics"}
              aria-label="Search available topics"
              className={`${inputClass} pl-9`}
            />
          </label>
          <div role="listbox" aria-label="Topic filter options" className="mt-2 max-h-60 overflow-y-auto">
            <button type="button" role="option" aria-selected={value === "all"} onClick={() => chooseTopic("all")} className="w-full rounded-lg px-3 py-2 text-left text-xs text-slate-200 hover:bg-[#142944]">
              All topics
            </button>
            <button type="button" role="option" aria-selected={value === "unassigned"} onClick={() => chooseTopic("unassigned")} className="w-full rounded-lg px-3 py-2 text-left text-xs text-slate-200 hover:bg-[#142944]">
              No topic
            </button>
            {needsSearch && normalizedQuery.length < 2 ? (
              <p className="px-3 py-3 text-xs leading-relaxed text-[#8ba2be]">
                Choose a subject first, or type at least two characters to search topics.
              </p>
            ) : shownOptions.length === 0 ? (
              <p className="px-3 py-3 text-xs text-[#8ba2be]">No matching topics.</p>
            ) : (
              <>
                {shownOptions.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="option"
                    aria-selected={value === option.id}
                    onClick={() => chooseTopic(option.id)}
                    className="w-full truncate rounded-lg px-3 py-2 text-left text-xs text-slate-200 hover:bg-[#142944]"
                  >
                    {option.label}
                  </button>
                ))}
                {matchingOptions.length > shownOptions.length && (
                  <p className="px-3 py-2 text-[11px] text-[#8ba2be]">Showing 50 results. Refine your search to see more.</p>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function NoteSection({
  title,
  icon,
  notes,
  subjectNames,
  topicNames,
  busy,
  onEdit,
  onPin,
  onDelete,
}: {
  title: string;
  icon: ReactNode;
  notes: Note[];
  subjectNames: ReadonlyMap<string, string>;
  topicNames: ReadonlyMap<string, string>;
  busy: boolean;
  onEdit: (note: Note) => void;
  onPin: (note: Note) => void;
  onDelete: (note: Note) => void;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        {icon}
        <h2 className="text-sm font-semibold text-white">{title}</h2>
        <span className="text-xs text-[#8ba2be]">({notes.length})</span>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {notes.map((note) => (
          <NoteCard
            key={note.id}
            note={note}
            subjectName={note.subject_id ? subjectNames.get(note.subject_id) ?? "Unknown subject" : null}
            topicName={note.topic_id ? topicNames.get(note.topic_id) ?? "Unknown topic" : null}
            busy={busy}
            onEdit={() => onEdit(note)}
            onPin={() => onPin(note)}
            onDelete={() => onDelete(note)}
          />
        ))}
      </div>
    </section>
  );
}

function NoteCard({
  note,
  subjectName,
  topicName,
  busy,
  onEdit,
  onPin,
  onDelete,
}: {
  note: Note;
  subjectName: string | null;
  topicName: string | null;
  busy: boolean;
  onEdit: () => void;
  onPin: () => void;
  onDelete: () => void;
}) {
  const preview = getNotePlainText(parseNoteDocument(note.content));
  const hasImages = getNoteImagePaths(parseNoteDocument(note.content)).length > 0;
  return (
    <Card>
      <CardContent className="flex h-full flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <button type="button" onClick={onEdit} className="min-w-0 flex-1 text-left" aria-label={`Open ${note.title}`}>
            <h3 className="line-clamp-2 break-words text-sm font-semibold text-white">{note.title}</h3>
          </button>
          <div className="flex shrink-0 items-center gap-1">
            {note.is_pinned && <Pin className="h-4 w-4 text-amber-300" aria-label="Pinned" />}
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onPin} disabled={busy} aria-label={note.is_pinned ? "Unpin note" : "Pin note"}>
              <Pin className={`h-4 w-4 ${note.is_pinned ? "text-amber-300" : ""}`} />
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onEdit} disabled={busy} aria-label="Edit note">
              <FileText className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8 text-rose-300 hover:text-rose-200" onClick={onDelete} disabled={busy} aria-label="Delete note">
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <p className="line-clamp-3 min-h-12 whitespace-pre-wrap break-words text-xs leading-relaxed text-[#a3b4c9]">
          {preview || (hasImages ? "Image note — open to view attached screenshots." : "No content yet.")}
        </p>

        <div className="flex flex-wrap gap-1.5">
          {subjectName && <Badge variant="sky">{subjectName}</Badge>}
          {topicName && <Badge variant="default">{topicName}</Badge>}
          {hasImages && <Badge variant="violet"><ImageIcon className="h-3 w-3" /> Images</Badge>}
          {note.tags.map((tag) => <Badge key={tag} variant="teal"><Tag className="h-3 w-3" />{tag}</Badge>)}
        </div>

        <div className="mt-auto flex flex-wrap justify-between gap-x-3 gap-y-1 border-t border-[#1c324f] pt-2 text-[10px] text-[#8ba2be]">
          <span>Created {formatDate(note.created_at)}</span>
          <span>Updated {formatDate(note.updated_at)}</span>
        </div>
      </CardContent>
    </Card>
  );
}

function SummaryCard({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 p-4">
        <div className="rounded-lg border border-[#29466b] bg-[#142944] p-2 text-teal-300">{icon}</div>
        <div>
          <p className="text-xs text-[#8ba2be]">{label}</p>
          <p className="mt-1 text-xl font-semibold text-white">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function Notice({
  kind,
  children,
  onDismiss,
}: {
  kind: "error" | "success";
  children: ReactNode;
  onDismiss?: () => void;
}) {
  const isSuccess = kind === "success";
  return (
    <div role={isSuccess ? "status" : "alert"} className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${isSuccess ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200" : "border-rose-500/35 bg-rose-500/10 text-rose-200"}`}>
      <span className="flex min-w-0 flex-1 items-start gap-2">
        <AlertCircle className={`mt-0.5 h-4 w-4 shrink-0 ${isSuccess ? "text-emerald-400" : "text-rose-400"}`} />
        <span className="space-y-2">{children}</span>
      </span>
      {onDismiss && <button type="button" onClick={onDismiss} aria-label="Dismiss message"><X className="h-4 w-4" /></button>}
    </div>
  );
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown"
    : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

const inputClass = "h-10 w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white focus:border-teal-400 focus:outline-none";
const smallSelectClass = "h-8 rounded-lg border border-[#29466b] bg-[#0b1829] px-2 text-xs text-white focus:border-teal-400 focus:outline-none";
