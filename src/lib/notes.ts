import type { JSONContent } from "@tiptap/core";

export const NOTE_IMAGE_BUCKET = "note-images";

export function parseNoteDocument(content: string): JSONContent {
  try {
    const parsed: unknown = JSON.parse(content);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      "type" in parsed &&
      parsed.type === "doc"
    ) {
      return parsed as JSONContent;
    }
  } catch {
    // Older notes may contain plain text rather than a TipTap document.
  }

  return {
    type: "doc",
    content: content.split(/\r?\n/).map((line) => ({
      type: "paragraph",
      content: line ? [{ type: "text", text: line }] : [],
    })),
  };
}

export function getNotePlainText(document: JSONContent): string {
  const parts: string[] = [];

  function visit(node: JSONContent) {
    if (node.type === "text" && typeof node.text === "string") {
      parts.push(node.text);
      return;
    }
    if (node.type === "hardBreak") {
      parts.push("\n");
      return;
    }
    node.content?.forEach(visit);
    if (
      node.type === "paragraph" ||
      node.type === "heading" ||
      node.type === "blockquote" ||
      node.type === "codeBlock"
    ) {
      parts.push("\n");
    }
  }

  visit(document);
  return parts.join("").replace(/\n{3,}/g, "\n\n").trim();
}

export function getNoteImagePaths(document: JSONContent): string[] {
  const paths = new Set<string>();

  function visit(node: JSONContent) {
    if (node.type === "image") {
      const path = node.attrs?.storagePath;
      if (typeof path === "string" && path) paths.add(path);
    }
    node.content?.forEach(visit);
  }

  visit(document);
  return [...paths];
}

export function mapNoteDocument(
  document: JSONContent,
  mapImage: (attrs: Record<string, unknown>) => Record<string, unknown>
): JSONContent {
  function visit(node: JSONContent): JSONContent {
    const attrs = node.attrs
      ? mapImage(node.attrs as Record<string, unknown>)
      : undefined;
    return {
      ...node,
      ...(attrs ? { attrs } : {}),
      ...(node.content ? { content: node.content.map(visit) } : {}),
    };
  }

  return visit(document);
}

export function noteDocumentToStorage(
  document: JSONContent,
  uploadedPaths: ReadonlyMap<string, string>
): string {
  const normalized = mapNoteDocument(document, (attrs) => {
    const pendingId = attrs.pendingId;
    if (typeof pendingId === "string") {
      const storagePath = uploadedPaths.get(pendingId);
      if (!storagePath) {
        throw new Error("An image has not finished uploading. Please retry saving.");
      }
      const { pendingId: _pendingId, ...remaining } = attrs;
      return { ...remaining, storagePath, src: "" };
    }
    if (typeof attrs.storagePath === "string") {
      return { ...attrs, src: "" };
    }
    if (typeof attrs.src === "string" && /^(data:|blob:)/i.test(attrs.src)) {
      throw new Error("An image must be uploaded to private Storage before the note can be saved.");
    }
    return attrs;
  });

  return JSON.stringify(normalized);
}

export function noteDocumentWithSignedUrls(
  document: JSONContent,
  signedUrls: ReadonlyMap<string, string>
): JSONContent {
  return mapNoteDocument(document, (attrs) => {
    const storagePath = attrs.storagePath;
    if (typeof storagePath !== "string") return attrs;
    const src = signedUrls.get(storagePath);
    if (!src) throw new Error("A note image could not be accessed. Retry loading the note.");
    return { ...attrs, src };
  });
}
