"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { mergeAttributes, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import TiptapImage from "@tiptap/extension-image";
import Image from "next/image";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  Loader2,
  Pin,
  Quote,
  Redo2,
  RotateCcw,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { generateUuid } from "@/lib/uuid";
import type { Note, Subject, Topic } from "@/types/database";

interface NoteDraft {
  title: string;
  subjectId: string;
  topicId: string;
  tags: string[];
  isPinned: boolean;
}

interface NoteEditorProps {
  note: Note | null;
  initialDocument: JSONContent;
  subjects: Subject[];
  topics: Topic[];
  busy: boolean;
  onClose: () => void;
  onSave: (
    draft: NoteDraft,
    document: JSONContent,
    pendingFiles: ReadonlyMap<string, File>
  ) => Promise<string | null>;
}

const imageMimeTypes = new Set(["image/png", "image/jpeg", "image/webp"]);

const NoteImage = TiptapImage.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      storagePath: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-storage-path"),
      },
      pendingId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-pending-id"),
      },
    };
  },
  renderHTML({ HTMLAttributes }) {
    const { storagePath, pendingId, ...imageAttributes } = HTMLAttributes;
    return [
      "img",
      mergeAttributes(imageAttributes, {
        "data-storage-path": storagePath,
        "data-pending-id": pendingId,
      }),
    ];
  },
});

export function NoteEditor({
  note,
  initialDocument,
  subjects,
  topics,
  busy,
  onClose,
  onSave,
}: NoteEditorProps) {
  const [draft, setDraft] = useState<NoteDraft>(() => ({
    title: note?.title ?? "",
    subjectId: note?.subject_id ?? "",
    topicId: note?.topic_id ?? "",
    tags: note?.tags ?? [],
    isPinned: note?.is_pinned ?? false,
  }));
  const [tagInput, setTagInput] = useState("");
  const [editorError, setEditorError] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [, setDocumentRevision] = useState(0);
  const editorRef = useRef<Editor | null>(null);
  const pendingFilesRef = useRef(new Map<string, File>());
  const pendingImageUrlsRef = useRef(new Map<string, string>());
  const fileInputRef = useRef<HTMLInputElement>(null);

  function insertImageFiles(files: File[]) {
    const accepted: File[] = [];
    const rejected: string[] = [];
    for (const file of files) {
      if (!imageMimeTypes.has(file.type)) {
        rejected.push(`${file.name}: use PNG, JPG, or WEBP.`);
      } else if (file.size > 10 * 1024 * 1024) {
        rejected.push(`${file.name}: maximum image size is 10 MB.`);
      } else {
        accepted.push(file);
      }
    }

    if (rejected.length) setEditorError(rejected.join(" "));
    else setEditorError(null);
    if (!accepted.length) return;

    const editor = editorRef.current;
    if (!editor) {
      setEditorError("The editor is still loading. Please retry adding the image.");
      return;
    }

    const createdIds: string[] = [];
    let imageNodes: {
      type: "image";
      attrs: { src: string; alt: string; title: string; storagePath: null; pendingId: string };
    }[];
    try {
      imageNodes = accepted.map((file) => {
        const pendingId = generateUuid();
        const src = URL.createObjectURL(file);
        pendingFilesRef.current.set(pendingId, file);
        pendingImageUrlsRef.current.set(pendingId, src);
        createdIds.push(pendingId);
        return {
          type: "image",
          attrs: {
            src,
            alt: file.name,
            title: file.name,
            storagePath: null,
            pendingId,
          },
        };
      });
    } catch (caught) {
      for (const pendingId of createdIds) {
        const objectUrl = pendingImageUrlsRef.current.get(pendingId);
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        pendingImageUrlsRef.current.delete(pendingId);
        pendingFilesRef.current.delete(pendingId);
      }
      setEditorError(caught instanceof Error ? caught.message : "Could not securely prepare the images.");
      return;
    }

    editor.chain().focus().insertContent(imageNodes).run();
    setDocumentRevision((revision) => revision + 1);
  }

  const editor = useEditor({
    immediatelyRender: false,
    content: initialDocument,
    extensions: [
      StarterKit,
      Underline,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      NoteImage.configure({ allowBase64: false }),
    ],
    editorProps: {
      attributes: {
        class: "tiptap min-h-64 px-4 py-3 text-sm text-slate-100 focus:outline-none",
        "aria-label": "Note content",
      },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.items ?? [])
          .filter((item) => item.kind === "file")
          .map((item) => item.getAsFile())
          .filter((file): file is File => file !== null);
        if (!files.length) return false;
        event.preventDefault();
        insertImageFiles(files);
        return true;
      },
      handleDOMEvents: {
        dragover: (_view, event) => {
          const dragEvent = event as DragEvent;
          if (!dragEvent.dataTransfer?.types.includes("Files")) return false;
          dragEvent.preventDefault();
          return true;
        },
      },
      handleDrop: (view, event) => {
        const dropEvent = event as DragEvent;
        const files = Array.from(dropEvent.dataTransfer?.files ?? []);
        if (!files.length) return false;
        dropEvent.preventDefault();
        const position = view.posAtCoords({ left: dropEvent.clientX, top: dropEvent.clientY });
        if (position) editorRef.current?.commands.setTextSelection(position.pos);
        insertImageFiles(files);
        return true;
      },
    },
    onUpdate: () => setDocumentRevision((revision) => revision + 1),
  });

  useEffect(() => {
    editorRef.current = editor;
    return () => {
      editorRef.current = null;
    };
  }, [editor]);

  useEffect(() => () => {
    pendingImageUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    pendingImageUrlsRef.current.clear();
    pendingFilesRef.current.clear();
  }, [editor]);

  const editorDocument = editor?.state.doc;
  const images = useMemo(() => {
    if (!editor) return [];
    const found: { key: string; pos: number; size: number; src: string; alt: string }[] = [];
    editorDocument?.descendants((node, pos) => {
      if (node.type.name !== "image") return;
      found.push({
        key: String(node.attrs.pendingId ?? node.attrs.storagePath ?? pos),
        pos,
        size: node.nodeSize,
        src: typeof node.attrs.src === "string" ? node.attrs.src : "",
        alt: typeof node.attrs.alt === "string" ? node.attrs.alt : "Note image",
      });
    });
    return found;
  }, [editor, editorDocument]);

  const availableTopics = useMemo(
    () => topics.filter((topic) => topic.subject_id === draft.subjectId),
    [topics, draft.subjectId]
  );

  function addTag(value = tagInput) {
    const tag = value.trim().replace(/^#/, "");
    if (!tag) return;
    setDraft((current) => current.tags.some((item) => item.toLocaleLowerCase() === tag.toLocaleLowerCase())
      ? current
      : { ...current, tags: [...current.tags, tag] });
    setTagInput("");
  }

  function handleTagKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addTag();
    } else if (event.key === "Backspace" && !tagInput && draft.tags.length) {
      setDraft((current) => ({ ...current, tags: current.tags.slice(0, -1) }));
    }
  }

  function removeImage(image: (typeof images)[number]) {
    if (!editor) return;
    editor.chain().focus().deleteRange({ from: image.pos, to: image.pos + image.size }).run();
    const pendingId = image.key;
    const file = pendingFilesRef.current.get(pendingId);
    if (file) {
      const objectUrl = pendingImageUrlsRef.current.get(pendingId);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      pendingImageUrlsRef.current.delete(pendingId);
      pendingFilesRef.current.delete(pendingId);
    }
    setDocumentRevision((revision) => revision + 1);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    const title = draft.title.trim();
    if (!title) {
      setEditorError("Enter a note title.");
      return;
    }
    if (draft.topicId && !availableTopics.some((topic) => topic.id === draft.topicId)) {
      setEditorError("Choose a topic that belongs to the selected subject.");
      return;
    }
    setEditorError(null);
    setSaveFailed(false);
    const activePendingIds = new Set<string>();
    editor.state.doc.descendants((node) => {
      if (node.type.name === "image" && typeof node.attrs.pendingId === "string") {
        activePendingIds.add(node.attrs.pendingId);
      }
    });
    const activePendingFiles = new Map(
      [...pendingFilesRef.current].filter(([pendingId]) => activePendingIds.has(pendingId))
    );
    const saveError = await onSave({ ...draft, title }, editor.getJSON(), activePendingFiles);
    if (saveError) {
      setEditorError(saveError);
      setSaveFailed(true);
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 backdrop-blur-xs sm:p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-label={note ? "Edit note" : "Add note"}
          className="flex max-h-[96vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#1c324f] bg-[#0f2036] shadow-2xl"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-[#1c324f] px-4 py-3 sm:px-6">
            <div>
              <h2 className="text-base font-semibold text-white">{note ? "Edit note" : "New note"}</h2>
              <p className="mt-0.5 text-xs text-[#8ba2be]">Your note is saved privately to your account.</p>
            </div>
            <Button variant="ghost" size="icon" onClick={onClose} disabled={busy} aria-label="Close editor">
              <X className="h-4 w-4" />
            </Button>
          </div>

          <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
              {editorError && <p role="alert" className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">{editorError}</p>}

              <div className="grid gap-3 md:grid-cols-2">
                <Field label="Note title">
                  <input
                    autoFocus
                    required
                    value={draft.title}
                    onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))}
                    className={inputClass}
                    placeholder="e.g. Python decorators"
                  />
                </Field>
                <Field label="Subject">
                  <select
                    value={draft.subjectId}
                    onChange={(event) => setDraft((current) => ({ ...current, subjectId: event.target.value, topicId: "" }))}
                    className={inputClass}
                  >
                    <option value="">No subject</option>
                    {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}{subject.is_archived ? " (archived)" : ""}</option>)}
                  </select>
                </Field>
              </div>

              <div className="grid gap-3 md:grid-cols-[1fr_auto]">
                <Field label="Topic">
                  <select
                    value={draft.topicId}
                    onChange={(event) => setDraft((current) => ({ ...current, topicId: event.target.value }))}
                    className={inputClass}
                    disabled={!draft.subjectId}
                  >
                    <option value="">{draft.subjectId ? "No topic" : "Select a subject first"}</option>
                    {availableTopics.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
                  </select>
                </Field>
                <label className="flex h-10 items-center gap-2 self-end rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-slate-200">
                  <input
                    type="checkbox"
                    checked={draft.isPinned}
                    onChange={(event) => setDraft((current) => ({ ...current, isPinned: event.target.checked }))}
                    className="accent-teal-400"
                  />
                  <Pin className="h-4 w-4 text-amber-300" />
                  Pin note
                </label>
              </div>

              <Field label="Tags">
                <div className="flex min-h-10 flex-wrap items-center gap-2 rounded-lg border border-[#29466b] bg-[#0b1829] p-2">
                  {draft.tags.map((tag) => (
                    <Badge key={tag} variant="teal" className="gap-1">
                      #{tag}
                      <button
                        type="button"
                        aria-label={`Remove tag ${tag}`}
                        onClick={() => setDraft((current) => ({ ...current, tags: current.tags.filter((item) => item !== tag) }))}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                  <input
                    value={tagInput}
                    onChange={(event) => setTagInput(event.target.value)}
                    onKeyDown={handleTagKeyDown}
                    onBlur={() => { if (tagInput.trim()) addTag(); }}
                    className="min-w-32 flex-1 bg-transparent px-1 text-sm text-white outline-none"
                    placeholder="Type a tag and press Enter"
                    aria-label="Add note tag"
                  />
                </div>
              </Field>

              <section className="space-y-2" aria-label="Rich text content">
                <div className="flex flex-wrap items-center gap-1 rounded-t-xl border border-[#29466b] bg-[#0b1829] p-2">
                  <ToolbarButton label="Bold" editor={editor} active={editor?.isActive("bold")} action={() => editor?.chain().focus().toggleBold().run()}><Bold /></ToolbarButton>
                  <ToolbarButton label="Italic" editor={editor} active={editor?.isActive("italic")} action={() => editor?.chain().focus().toggleItalic().run()}><Italic /></ToolbarButton>
                  <ToolbarButton label="Underline" editor={editor} active={editor?.isActive("underline")} action={() => editor?.chain().focus().toggleUnderline().run()}><UnderlineIcon /></ToolbarButton>
                  <ToolbarButton label="Heading 1" editor={editor} active={editor?.isActive("heading", { level: 1 })} action={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}><Heading1 /></ToolbarButton>
                  <ToolbarButton label="Heading 2" editor={editor} active={editor?.isActive("heading", { level: 2 })} action={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 /></ToolbarButton>
                  <ToolbarButton label="Heading 3" editor={editor} active={editor?.isActive("heading", { level: 3 })} action={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}><Heading3 /></ToolbarButton>
                  <ToolbarButton label="Align left" editor={editor} active={editor?.isActive({ textAlign: "left" })} action={() => editor?.chain().focus().setTextAlign("left").run()}><AlignLeft /></ToolbarButton>
                  <ToolbarButton label="Align center" editor={editor} active={editor?.isActive({ textAlign: "center" })} action={() => editor?.chain().focus().setTextAlign("center").run()}><AlignCenter /></ToolbarButton>
                  <ToolbarButton label="Align right" editor={editor} active={editor?.isActive({ textAlign: "right" })} action={() => editor?.chain().focus().setTextAlign("right").run()}><AlignRight /></ToolbarButton>
                  <ToolbarButton label="Bulleted list" editor={editor} active={editor?.isActive("bulletList")} action={() => editor?.chain().focus().toggleBulletList().run()}><List /></ToolbarButton>
                  <ToolbarButton label="Numbered list" editor={editor} active={editor?.isActive("orderedList")} action={() => editor?.chain().focus().toggleOrderedList().run()}><ListOrdered /></ToolbarButton>
                  <ToolbarButton label="Blockquote" editor={editor} active={editor?.isActive("blockquote")} action={() => editor?.chain().focus().toggleBlockquote().run()}><Quote /></ToolbarButton>
                  <ToolbarButton label="Code block" editor={editor} active={editor?.isActive("codeBlock")} action={() => editor?.chain().focus().toggleCodeBlock().run()}><Code2 /></ToolbarButton>
                  <ToolbarButton label="Inline code" editor={editor} active={editor?.isActive("code")} action={() => editor?.chain().focus().toggleCode().run()}><span className="font-mono text-xs">&lt;/&gt;</span></ToolbarButton>
                  <ToolbarButton label="Undo" editor={editor} action={() => editor?.chain().focus().undo().run()}><Undo2 /></ToolbarButton>
                  <ToolbarButton label="Redo" editor={editor} action={() => editor?.chain().focus().redo().run()}><Redo2 /></ToolbarButton>
                  <ToolbarButton label="Clear formatting" editor={editor} action={() => editor?.chain().focus().clearNodes().unsetAllMarks().run()}><RotateCcw /></ToolbarButton>
                  <Button type="button" variant="ghost" size="icon" onClick={() => fileInputRef.current?.click()} aria-label="Upload images">
                    <ImagePlus className="h-4 w-4" />
                  </Button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    className="hidden"
                    onChange={(event) => {
                      insertImageFiles(Array.from(event.target.files ?? []));
                      event.currentTarget.value = "";
                    }}
                  />
                </div>
                <div
                  className="notes-editor-content min-h-64 rounded-b-xl border border-t-0 border-[#29466b] bg-[#0b1829]"
                  onClick={(event) => {
                    const target = event.target;
                    if (target instanceof HTMLImageElement && target.src) setImagePreview(target.src);
                  }}
                >
                  <EditorContent editor={editor} />
                </div>
                <p className="text-[11px] text-[#8ba2be]">Paste text or screenshots with Ctrl+V, upload multiple images, or drag images into the editor.</p>

                {images.length > 0 && (
                  <div className="space-y-2 rounded-xl border border-[#1c324f] bg-[#0b1829] p-3">
                    <p className="text-xs font-medium text-slate-300">Images in this note ({images.length})</p>
                    <div className="flex flex-wrap gap-2">
                      {images.map((image) => (
                        <div key={image.key} className="relative h-20 w-24 overflow-hidden rounded-lg border border-[#29466b]">
                          <button type="button" onClick={() => setImagePreview(image.src)} className="h-full w-full" aria-label={`Preview ${image.alt}`}>
                            {image.src ? <Image src={image.src} alt={image.alt} fill sizes="96px" unoptimized className="object-cover" /> : <span className="flex h-full items-center justify-center text-xs text-slate-400">Image</span>}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeImage(image)}
                            className="absolute right-1 top-1 rounded bg-[#07111f]/90 p-1 text-rose-300"
                            aria-label={`Remove ${image.alt}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#1c324f] px-4 py-3 sm:px-6">
              <span className="text-[11px] text-[#8ba2be]">{images.length} image{images.length === 1 ? "" : "s"} · {draft.tags.length} tag{draft.tags.length === 1 ? "" : "s"}</span>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
                <Button type="submit" disabled={busy || !editor}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  {busy ? "Saving…" : saveFailed ? "Retry save" : note ? "Save changes" : "Save note"}
                </Button>
              </div>
            </div>
          </form>
        </div>
      </div>

      {imagePreview && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4" role="dialog" aria-modal="true" aria-label="Image preview" onClick={() => setImagePreview(null)}>
          <Button variant="ghost" size="icon" className="absolute right-4 top-4" onClick={() => setImagePreview(null)} aria-label="Close image preview"><X className="h-5 w-5" /></Button>
          <Image src={imagePreview} alt="Expanded note image" width={1600} height={1200} sizes="90vw" unoptimized className="max-h-[90vh] max-w-full rounded-xl object-contain" onClick={(event) => event.stopPropagation()} />
        </div>
      )}
    </>
  );
}

function ToolbarButton({
  label,
  editor,
  active = false,
  action,
  children,
}: {
  label: string;
  editor: Editor | null;
  active?: boolean;
  action: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant={active ? "primary" : "ghost"}
      size="icon"
      onClick={action}
      disabled={!editor}
      aria-label={label}
      title={label}
      className="h-8 w-8"
    >
      {children}
    </Button>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-300">{label}</span>{children}</label>;
}

const inputClass = "h-10 w-full rounded-lg border border-[#29466b] bg-[#0b1829] px-3 text-sm text-white focus:border-teal-400 focus:outline-none";
