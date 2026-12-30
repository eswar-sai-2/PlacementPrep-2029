"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  Play,
  PlaySquare,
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
import { getTodayString } from "@/lib/utils/dates";
import { getYouTubeEmbedUrl, getYouTubeThumbnailUrl, getYouTubeVideoId } from "@/lib/youtube";
import type { Subject, Topic, WatchedStatus, YouTubeVideo } from "@/types/database";

interface YouTubeLibraryClientProps {
  isConfigured: boolean;
  userId: string | null;
  initialVideos: YouTubeVideo[];
  initialSubjects: Subject[];
  initialTopics: Topic[];
  initialError: string | null;
}

interface VideoForm {
  title: string;
  youtubeUrl: string;
  subjectId: string;
  topicId: string;
  channelName: string;
  description: string;
  personalNotes: string;
  durationMinutes: string;
  watchedStatus: WatchedStatus;
  dateWatched: string;
}

const WATCH_STATUSES: WatchedStatus[] = ["Not Watched", "Watching", "Completed"];

function blankVideoForm(): VideoForm {
  return {
    title: "",
    youtubeUrl: "",
    subjectId: "",
    topicId: "",
    channelName: "",
    description: "",
    personalNotes: "",
    durationMinutes: "",
    watchedStatus: "Not Watched",
    dateWatched: "",
  };
}

export function YouTubeLibraryClient({
  isConfigured,
  userId,
  initialVideos,
  initialSubjects,
  initialTopics,
  initialError,
}: YouTubeLibraryClientProps) {
  const router = useRouter();
  const [videos, setVideos] = useState(initialVideos);
  const [subjects, setSubjects] = useState(initialSubjects);
  const [topics, setTopics] = useState(initialTopics);
  const [error, setError] = useState(initialError);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [videoEditor, setVideoEditor] = useState<{ video: YouTubeVideo | null; form: VideoForm } | null>(null);
  const [deletingVideo, setDeletingVideo] = useState<YouTubeVideo | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [previewVideoId, setPreviewVideoId] = useState<string | null>(null);

  useEffect(() => {
    setVideos(initialVideos);
    setSubjects(initialSubjects);
    setTopics(initialTopics);
    setError(initialError);
  }, [initialVideos, initialSubjects, initialTopics, initialError]);

  const subjectsById = useMemo(
    () => new Map(subjects.map((subject) => [subject.id, subject])),
    [subjects]
  );
  const topicsById = useMemo(
    () => new Map(topics.map((topic) => [topic.id, topic])),
    [topics]
  );
  const filteredVideos = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return videos.filter((video) => {
      const matchesSubject =
        subjectFilter === "all" ||
        (subjectFilter === "unassigned" ? !video.subject_id : video.subject_id === subjectFilter);
      const matchesStatus = statusFilter === "all" || video.watched_status === statusFilter;
      const matchesQuery =
        !normalizedQuery ||
        [video.title, video.channel_name, video.description, video.personal_notes]
          .some((value) => value.toLocaleLowerCase().includes(normalizedQuery));
      return matchesSubject && matchesStatus && matchesQuery;
    });
  }, [videos, query, subjectFilter, statusFilter]);
  const watchedCount = videos.filter((video) => video.watched_status === "Completed").length;
  const notWatchedCount = videos.filter((video) => video.watched_status === "Not Watched").length;
  const watchingCount = videos.filter((video) => video.watched_status === "Watching").length;

  async function getAuthenticatedClient() {
    const supabase = createClient();
    if (!supabase) throw new Error("Supabase is not configured. See the setup guide in Settings.");
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user || user.id !== userId) {
      throw new Error(authError?.message ?? "Your session changed. Sign in again and retry.");
    }
    return { supabase, user };
  }

  function openCreateVideo() {
    setModalError(null);
    setVideoEditor({ video: null, form: blankVideoForm() });
  }

  function openEditVideo(video: YouTubeVideo) {
    setModalError(null);
    setVideoEditor({
      video,
      form: {
        title: video.title,
        youtubeUrl: video.youtube_url,
        subjectId: video.subject_id ?? "",
        topicId: video.topic_id ?? "",
        channelName: video.channel_name,
        description: video.description,
        personalNotes: video.personal_notes,
        durationMinutes: video.duration_minutes?.toString() ?? "",
        watchedStatus: video.watched_status,
        dateWatched: video.date_watched ?? "",
      },
    });
  }

  function updateForm<K extends keyof VideoForm>(key: K, value: VideoForm[K]) {
    setVideoEditor((current) => current ? { ...current, form: { ...current.form, [key]: value } } : current);
  }

  async function saveVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!videoEditor) return;
    const form = videoEditor.form;
    const title = form.title.trim();
    const videoId = getYouTubeVideoId(form.youtubeUrl);
    if (!title) {
      setModalError("Enter a video title.");
      return;
    }
    if (!videoId) {
      setModalError("Enter a valid YouTube video URL (watch, youtu.be, shorts, embed, or live link).");
      return;
    }
    const duration = form.durationMinutes.trim() ? Number(form.durationMinutes) : null;
    if (duration !== null && (!Number.isInteger(duration) || duration <= 0)) {
      setModalError("Video duration must be a positive whole number of minutes.");
      return;
    }
    if (form.subjectId && !subjectsById.has(form.subjectId)) {
      setModalError("The selected subject is unavailable.");
      return;
    }
    const selectedTopic = form.topicId ? topicsById.get(form.topicId) : undefined;
    if (form.topicId && !selectedTopic) {
      setModalError("The selected topic is unavailable.");
      return;
    }
    if (selectedTopic?.subject_id && form.subjectId && selectedTopic.subject_id !== form.subjectId) {
      setModalError("Choose a topic from the selected subject or clear the subject selection.");
      return;
    }

    setBusy(true);
    setModalError(null);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await getAuthenticatedClient();
      const values = {
        title,
        youtube_url: form.youtubeUrl.trim(),
        subject_id: form.subjectId || selectedTopic?.subject_id || null,
        topic_id: form.topicId || null,
        channel_name: form.channelName.trim(),
        description: form.description.trim(),
        personal_notes: form.personalNotes.trim(),
        duration_minutes: duration,
        watched_status: form.watchedStatus,
        date_watched: form.dateWatched || null,
      };

      if (videoEditor.video) {
        const { data, error: updateError } = await supabase
          .from("youtube_videos")
          .update(values)
          .eq("id", videoEditor.video.id)
          .eq("user_id", user.id)
          .select()
          .single();
        if (updateError) throw new Error(formatSupabaseError(updateError));
        setVideos((current) => current.map((video) => video.id === data.id ? data as YouTubeVideo : video));
        setSuccess(`Updated "${title}".`);
      } else {
        const { data, error: insertError } = await supabase
          .from("youtube_videos")
          .insert({ ...values, user_id: user.id })
          .select()
          .single();
        if (insertError) throw new Error(formatSupabaseError(insertError));
        setVideos((current) => [data as YouTubeVideo, ...current]);
        setSuccess(`Saved "${title}" to your YouTube library.`);
      }

      setVideoEditor(null);
      router.refresh();
    } catch (caught) {
      setModalError(caught instanceof Error ? caught.message : "Could not save this video.");
    } finally {
      setBusy(false);
    }
  }

  async function updateWatchStatus(video: YouTubeVideo, status: WatchedStatus) {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await getAuthenticatedClient();
      const { data, error: updateError } = await supabase
        .from("youtube_videos")
        .update({
          watched_status: status,
          date_watched: status === "Completed" ? video.date_watched ?? getTodayString() : null,
        })
        .eq("id", video.id)
        .eq("user_id", user.id)
        .select()
        .single();
      if (updateError) throw new Error(formatSupabaseError(updateError));
      setVideos((current) => current.map((item) => item.id === data.id ? data as YouTubeVideo : item));
      setSuccess(`Updated watch status for "${video.title}".`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update watch status.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteVideo() {
    if (!deletingVideo) return;
    setBusy(true);
    setModalError(null);
    setError(null);
    setSuccess(null);
    try {
      const { supabase, user } = await getAuthenticatedClient();
      const { data, error: deleteError } = await supabase
        .from("youtube_videos")
        .delete()
        .eq("id", deletingVideo.id)
        .eq("user_id", user.id)
        .select("id")
        .single();
      if (deleteError) throw new Error(formatSupabaseError(deleteError));
      setVideos((current) => current.filter((video) => video.id !== data.id));
      setDeletingVideo(null);
      setSuccess(`Deleted "${deletingVideo.title}".`);
      router.refresh();
    } catch (caught) {
      setModalError(caught instanceof Error ? caught.message : "Could not delete this video.");
    } finally {
      setBusy(false);
    }
  }

  if (!isConfigured) {
    return (
      <EmptyState
        icon={<PlaySquare className="h-5 w-5" />}
        title="Supabase credentials required"
        description="Configure Supabase in Settings to save and sync your YouTube videos."
        action={<Link className="text-sm text-teal-300 underline" href="/settings#supabase-setup">Open setup guide</Link>}
      />
    );
  }

  if (!userId) {
    return (
      <EmptyState
        icon={<AlertCircle className="h-5 w-5 text-amber-400" />}
        title="Sign in to access your YouTube library"
        description="Saved videos and notes are private to your authenticated Supabase account."
        action={<Link className="text-sm text-teal-300 underline" href="/login?redirectedFrom=/videos">Sign in</Link>}
      />
    );
  }

  return (
    <div className="space-y-5">
      {error && <Notice kind="error" onDismiss={() => setError(null)}>{error}</Notice>}
      {success && <Notice kind="success" onDismiss={() => setSuccess(null)}>{success}</Notice>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Saved videos" value={String(videos.length)} />
        <SummaryCard label="Watched" value={String(watchedCount)} />
        <SummaryCard label="Not watched" value={String(notWatchedCount)} />
        <SummaryCard label="Currently watching" value={String(watchingCount)} />
      </div>

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
          <label className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647f9f]" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search videos, channels, and personal notes"
              aria-label="Search YouTube videos"
              className={`${inputClass} pl-9`}
            />
          </label>
          <select value={subjectFilter} onChange={(event) => setSubjectFilter(event.target.value)} aria-label="Filter by subject" className={filterClass}>
            <option value="all">All subjects</option>
            <option value="unassigned">Unassigned</option>
            {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
          </select>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by watch status" className={filterClass}>
            <option value="all">All watch statuses</option>
            {WATCH_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
          <Button onClick={openCreateVideo}><Plus className="h-4 w-4" /> Add video</Button>
        </CardContent>
      </Card>

      {videos.length === 0 ? (
        <EmptyState
          icon={<PlaySquare className="h-5 w-5" />}
          title="Your YouTube library is empty"
          description="Save a valid YouTube video URL to keep its subject, topic, watch status, and personal notes together."
          action={<Button onClick={openCreateVideo}><Plus className="h-4 w-4" /> Add your first video</Button>}
        />
      ) : filteredVideos.length === 0 ? (
        <EmptyState
          icon={<Search className="h-5 w-5" />}
          title="No videos match these filters"
          description="Try another search, subject, or watch status."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredVideos.map((video) => {
            const videoId = getYouTubeVideoId(video.youtube_url);
            const subject = video.subject_id ? subjectsById.get(video.subject_id) : undefined;
            const topic = video.topic_id ? topicsById.get(video.topic_id) : undefined;
            const isPreviewOpen = previewVideoId === video.id && videoId !== null;
            return (
              <Card key={video.id} className="overflow-hidden">
                {videoId ? (
                  <div className="relative aspect-video w-full overflow-hidden bg-[#07111f]">
                    {isPreviewOpen ? (
                      <>
                        <iframe
                          src={getYouTubeEmbedUrl(videoId)}
                          title={`Preview: ${video.title}`}
                          className="absolute inset-0 h-full w-full border-0"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                          allowFullScreen
                          referrerPolicy="strict-origin-when-cross-origin"
                        />
                        <button
                          type="button"
                          onClick={() => setPreviewVideoId(null)}
                          aria-label={`Close preview of ${video.title}`}
                          className="absolute right-2 top-2 rounded-md bg-black/75 p-1.5 text-white hover:bg-black"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPreviewVideoId(video.id)}
                        aria-label={`Preview ${video.title}`}
                        className="group absolute inset-0 block w-full bg-[#07111f] bg-cover bg-center text-left"
                        style={{
                          backgroundImage: `linear-gradient(0deg, rgba(7,17,31,.45), rgba(7,17,31,.02)), url("${getYouTubeThumbnailUrl(videoId)}")`,
                        }}
                      >
                        <span className="absolute inset-0 flex items-center justify-center">
                          <span className="flex h-12 w-16 items-center justify-center rounded-xl bg-black/65 text-white transition-transform group-hover:scale-105">
                            <Play className="h-6 w-6 fill-current" />
                          </span>
                        </span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex aspect-video items-center justify-center bg-[#07111f] text-xs text-[#8ba2be]">
                    This saved URL is not a valid YouTube video link.
                  </div>
                )}
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="break-words text-sm font-semibold text-white">{video.title}</h2>
                      {video.channel_name && <p className="mt-1 truncate text-xs text-[#8ba2be]">{video.channel_name}</p>}
                    </div>
                    <Badge variant={video.watched_status === "Completed" ? "emerald" : video.watched_status === "Watching" ? "sky" : "default"}>
                      {video.watched_status}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {subject && <Badge variant="teal">{subject.name}</Badge>}
                    {topic && <Badge variant="default">{topic.name}</Badge>}
                    {video.duration_minutes && <Badge variant="default">{video.duration_minutes} min</Badge>}
                  </div>
                  {video.description && <p className="line-clamp-2 text-xs leading-relaxed text-[#8ba2be]">{video.description}</p>}
                  {video.personal_notes && (
                    <div className="rounded-lg border border-[#1c324f] bg-[#0b1829] p-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[#647f9f]">Personal notes</p>
                      <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-slate-200">{video.personal_notes}</p>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1c324f] pt-3">
                    <select
                      value={video.watched_status}
                      disabled={busy}
                      onChange={(event) => updateWatchStatus(video, event.target.value as WatchedStatus)}
                      aria-label={`Watch status for ${video.title}`}
                      className="h-8 min-w-0 rounded-lg border border-[#29466b] bg-[#0b1829] px-2 text-xs text-white"
                    >
                      {WATCH_STATUSES.map((status) => <option key={status}>{status}</option>)}
                    </select>
                    <div className="flex gap-1">
                      <a href={video.youtube_url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-teal-300 hover:bg-[#142944]">
                        <ExternalLink className="h-3.5 w-3.5" /> Open
                      </a>
                      <Button variant="ghost" size="sm" onClick={() => openEditVideo(video)} disabled={busy}>Edit</Button>
                      <Button variant="ghost" size="sm" className="text-rose-300 hover:text-rose-200" onClick={() => { setModalError(null); setDeletingVideo(video); }} disabled={busy} aria-label={`Delete ${video.title}`}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                  {video.date_watched && <p className="text-[11px] text-[#647f9f]">Watched {video.date_watched}</p>}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {videoEditor && (
        <Modal
          title={videoEditor.video ? "Edit saved video" : "Add a YouTube video"}
          onClose={() => { if (!busy) { setVideoEditor(null); setModalError(null); } }}
        >
          <form onSubmit={saveVideo} className="space-y-3">
            {modalError && <ModalError>{modalError}</ModalError>}
            <Field label="Video title">
              <input autoFocus required value={videoEditor.form.title} onChange={(event) => updateForm("title", event.target.value)} className={inputClass} />
            </Field>
            <Field label="YouTube URL">
              <input required type="url" value={videoEditor.form.youtubeUrl} onChange={(event) => updateForm("youtubeUrl", event.target.value)} placeholder="https://www.youtube.com/watch?v=..." className={inputClass} />
            </Field>
            {getYouTubeVideoId(videoEditor.form.youtubeUrl) && (
              <div
                className="aspect-video rounded-lg border border-[#1c324f] bg-[#07111f]"
                style={{
                  backgroundImage: `url("${getYouTubeThumbnailUrl(getYouTubeVideoId(videoEditor.form.youtubeUrl)!)}")`,
                  backgroundPosition: "center",
                  backgroundSize: "cover",
                }}
                role="img"
                aria-label="YouTube video thumbnail preview"
              />
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Subject">
                <select
                  value={videoEditor.form.subjectId}
                  onChange={(event) => {
                    const subjectId = event.target.value;
                    const selectedTopic = topicsById.get(videoEditor.form.topicId);
                    setVideoEditor((current) => current ? {
                      ...current,
                      form: {
                        ...current.form,
                        subjectId,
                        topicId: selectedTopic?.subject_id && selectedTopic.subject_id !== subjectId ? "" : current.form.topicId,
                      },
                    } : current);
                  }}
                  className={inputClass}
                >
                  <option value="">Unassigned</option>
                  {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
                </select>
              </Field>
              <Field label="Related topic">
                <select
                  value={videoEditor.form.topicId}
                  onChange={(event) => {
                    const topicId = event.target.value;
                    const selectedTopic = topicsById.get(topicId);
                    setVideoEditor((current) => current ? {
                      ...current,
                      form: {
                        ...current.form,
                        topicId,
                        subjectId: selectedTopic?.subject_id ?? current.form.subjectId,
                      },
                    } : current);
                  }}
                  className={inputClass}
                >
                  <option value="">No topic</option>
                  {topics
                    .filter((topic) => !videoEditor.form.subjectId || !topic.subject_id || topic.subject_id === videoEditor.form.subjectId)
                    .map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
                </select>
              </Field>
              <Field label="Channel name (optional)">
                <input value={videoEditor.form.channelName} onChange={(event) => updateForm("channelName", event.target.value)} className={inputClass} />
              </Field>
              <Field label="Duration in minutes (optional)">
                <input type="number" min={1} step={1} value={videoEditor.form.durationMinutes} onChange={(event) => updateForm("durationMinutes", event.target.value)} className={inputClass} />
              </Field>
              <Field label="Watch status">
                <select
                  value={videoEditor.form.watchedStatus}
                  onChange={(event) => {
                    const watchedStatus = event.target.value as WatchedStatus;
                    setVideoEditor((current) => current ? {
                      ...current,
                      form: {
                        ...current.form,
                        watchedStatus,
                        dateWatched: watchedStatus === "Completed"
                          ? current.form.dateWatched || getTodayString()
                          : "",
                      },
                    } : current);
                  }}
                  className={inputClass}
                >
                  {WATCH_STATUSES.map((status) => <option key={status}>{status}</option>)}
                </select>
              </Field>
              <Field label="Date watched (optional)">
                <input type="date" value={videoEditor.form.dateWatched} onChange={(event) => updateForm("dateWatched", event.target.value)} className={inputClass} />
              </Field>
            </div>
            <Field label="Description (optional)">
              <textarea rows={2} value={videoEditor.form.description} onChange={(event) => updateForm("description", event.target.value)} className={inputClass} />
            </Field>
            <Field label="Personal notes">
              <textarea rows={3} value={videoEditor.form.personalNotes} onChange={(event) => updateForm("personalNotes", event.target.value)} className={inputClass} />
            </Field>
            <div className="flex justify-end gap-2 border-t border-[#1c324f] pt-3">
              <Button type="button" variant="ghost" onClick={() => { setVideoEditor(null); setModalError(null); }} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{videoEditor.video ? "Save changes" : "Save video"}</Button>
            </div>
          </form>
        </Modal>
      )}

      {deletingVideo && (
        <Modal title="Delete saved video?" onClose={() => { if (!busy) { setDeletingVideo(null); setModalError(null); } }}>
          {modalError && <ModalError>{modalError}</ModalError>}
          <p className="text-sm text-[#8ba2be]">Permanently remove <strong className="text-white">{deletingVideo.title}</strong> from your YouTube library?</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => { setDeletingVideo(null); setModalError(null); }} disabled={busy}>Cancel</Button>
            <Button variant="danger" onClick={deleteVideo} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Delete video</Button>
          </div>
        </Modal>
      )}
    </div>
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
