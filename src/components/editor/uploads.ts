import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import { IMAGE_MAX_BYTES, IMAGE_TYPES } from "@/lib/editor/schema";

/**
 * Image uploads: validates a file, shows an inline placeholder (a widget decoration, never part of
 * the document), POSTs it through `uploadImage`, and replaces the placeholder with an `image` node on
 * success or an inline dismissible error on failure.
 */

interface ImageUploadStorage {
  active: number;
}

declare module "@tiptap/core" {
  interface Storage {
    imageUpload: ImageUploadStorage;
  }
  interface EditorEvents {
    /** true when image uploads start, false when the last one settles. */
    imageUploadBusy: boolean;
  }
}

type Meta =
  | { type: "add"; id: number; pos: number; name: string }
  | { type: "error"; id: number; message: string }
  | { type: "remove"; id: number };

interface DecoSpec {
  id: number;
  status: "uploading" | "error";
  key: string;
}

const key = new PluginKey<DecorationSet>("imageUpload");

let nextId = 1;

function placeholderDom(name: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "pe-upload-placeholder";
  el.contentEditable = "false";
  el.setAttribute("role", "status");
  const spin = document.createElement("span");
  spin.className = "pe-upload-spinner";
  spin.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.className = "pe-upload-text";
  text.textContent = `Uploading ${name}…`;
  el.append(spin, text);
  return el;
}

function errorDom(message: string, dismiss: () => void): HTMLElement {
  const el = document.createElement("div");
  el.className = "pe-upload-error";
  el.contentEditable = "false";
  el.setAttribute("role", "alert");
  const text = document.createElement("span");
  text.className = "pe-upload-text";
  text.textContent = message;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "pe-upload-dismiss";
  btn.setAttribute("aria-label", "Dismiss upload error");
  btn.textContent = "×";
  btn.addEventListener("mousedown", (e) => e.preventDefault());
  btn.addEventListener("click", dismiss);
  el.append(text, btn);
  return el;
}

function widget(
  pos: number,
  spec: DecoSpec,
  view: () => EditorView,
  name: string,
  message?: string,
): Decoration {
  return Decoration.widget(
    pos,
    () =>
      spec.status === "uploading"
        ? placeholderDom(name)
        : errorDom(message ?? "Upload failed", () => {
            const v = view();
            v.dispatch(v.state.tr.setMeta(key, { type: "remove", id: spec.id } satisfies Meta));
            v.focus();
          }),
    // side 1: content inserted at the same boundary lands before the widget, so a batch keeps its order.
    { side: 1, key: spec.key, id: spec.id, status: spec.status },
  );
}

function findWidget(state: EditorState, id: number): { from: number } | null {
  const set = key.getState(state);
  const found = set?.find(undefined, undefined, (spec) => spec.id === id)[0];
  return found ? { from: found.from } : null;
}

/** Nearest block boundary for a position: after the textblock holding it, or before it when it is empty. */
function blockBoundary(doc: PMNode, pos: number): number {
  const $pos = doc.resolve(pos);
  if (!$pos.parent.isTextblock) return pos;
  return $pos.parent.content.size === 0 ? $pos.before() : $pos.after();
}

function validateImage(file: File): string | null {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return `${file.name || "File"} is not a supported image (PNG, JPEG, WebP, GIF or AVIF).`;
  }
  if (file.size > IMAGE_MAX_BYTES) {
    return `${file.name || "Image"} is larger than ${Math.round(IMAGE_MAX_BYTES / 1024 / 1024)} MB.`;
  }
  return null;
}

function errorMessage(data: unknown, status: number): string {
  if (data && typeof data === "object" && "error" in data && typeof data.error === "string") return data.error;
  return `Upload failed (${status})`;
}

/** `{ width, height }` from the upload response when both are positive integers, otherwise null (no size attrs). */
function uploadedSize(data: unknown): { width: number; height: number } | null {
  if (!data || typeof data !== "object" || !("width" in data) || !("height" in data)) return null;
  const { width, height } = data;
  return typeof width === "number" && typeof height === "number" && Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0
    ? { width, height }
    : null;
}

/**
 * Uploads one image to `/api/media` and returns its `/media/...` URL and intrinsic size (when the server
 * could read it). Validates type and size first. Throws an `Error` whose message can be shown as is.
 */
export async function uploadImage(file: File): Promise<{ url: string; width?: number; height?: number }> {
  const invalid = validateImage(file);
  if (invalid) throw new Error(invalid);
  const body = new FormData();
  body.append("file", file);
  let res: Response;
  try {
    res = await fetch("/api/media", { method: "POST", body });
  } catch {
    throw new Error("Couldn't reach the server. Try again.");
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON body: reported below */
  }
  const url = data && typeof data === "object" && "url" in data ? data.url : null;
  if (!res.ok || typeof url !== "string" || !url) throw new Error(errorMessage(data, res.status));
  return { url, ...uploadedSize(data) };
}

async function uploadOne(editor: Editor, file: File, id: number) {
  const dispatchMeta = (meta: Meta, extra?: (tr: Transaction) => void) => {
    if (editor.isDestroyed) return;
    const tr = editor.state.tr.setMeta(key, meta);
    extra?.(tr);
    editor.view.dispatch(tr);
  };
  try {
    const { url, ...size } = await uploadImage(file);
    if (editor.isDestroyed) return;
    const at = findWidget(editor.state, id);
    if (!at) return; // placeholder was dismissed or the content was replaced
    const node = editor.schema.nodes.image.create({ src: url, alt: "", title: null, ...size });
    dispatchMeta({ type: "remove", id }, (tr) => {
      tr.insert(at.from, node);
    });
  } catch (err) {
    const message = err instanceof Error && err.message ? err.message : "Upload failed";
    dispatchMeta({ type: "error", id, message });
  }
}

/** Validates and uploads `files` as images, placing them at the block boundary nearest `at` (default: selection). */
export function uploadImages(editor: Editor, files: File[], at?: number): void {
  if (files.length === 0 || editor.isDestroyed) return;
  const storage = editor.storage.imageUpload;
  const pos = blockBoundary(editor.state.doc, Math.min(at ?? editor.state.selection.to, editor.state.doc.content.size));

  const queue: { file: File; id: number }[] = [];
  for (const file of files) {
    const id = nextId++;
    // Checked here as well as in uploadImage so a bad file fails at once instead of after the uploads queued before it.
    const invalid = validateImage(file);
    editor.view.dispatch(editor.state.tr.setMeta(key, { type: "add", id, pos, name: file.name } satisfies Meta));
    if (invalid) {
      editor.view.dispatch(editor.state.tr.setMeta(key, { type: "error", id, message: invalid } satisfies Meta));
    } else {
      queue.push({ file, id });
    }
  }
  if (queue.length === 0) return;

  const setActive = (delta: number) => {
    const before = storage.active;
    storage.active += delta;
    if ((before === 0) !== (storage.active === 0)) editor.emit("imageUploadBusy", storage.active > 0);
  };
  setActive(queue.length);
  void (async () => {
    for (const { file, id } of queue) {
      await uploadOne(editor, file, id);
      setActive(-1);
    }
  })();
}

/** Opens the native file picker and uploads the chosen images at the current selection. */
export function pickImages(editor: Editor): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = IMAGE_TYPES.join(",");
  input.multiple = true;
  const at = editor.state.selection.to;
  input.addEventListener("change", () => {
    uploadImages(editor, Array.from(input.files ?? []), at);
  });
  input.click();
}

export const ImageUpload = Extension.create<Record<string, never>, ImageUploadStorage>({
  name: "imageUpload",

  addStorage() {
    return { active: 0 };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            let next = set.map(tr.mapping, tr.doc);
            const meta = tr.getMeta(key) as Meta | undefined;
            if (!meta) return next;
            const existing = next.find(undefined, undefined, (spec) => spec.id === meta.id)[0];
            if (meta.type === "add") {
              const spec: DecoSpec = { id: meta.id, status: "uploading", key: `u${meta.id}` };
              next = next.add(tr.doc, [widget(meta.pos, spec, () => editor.view, meta.name)]);
            } else if (meta.type === "error") {
              if (existing) {
                const spec: DecoSpec = { id: meta.id, status: "error", key: `e${meta.id}` };
                next = next.remove([existing]).add(tr.doc, [widget(existing.from, spec, () => editor.view, "", meta.message)]);
              }
            } else if (existing) {
              next = next.remove([existing]);
            }
            return next;
          },
        },
        props: {
          decorations: (state) => key.getState(state),
        },
      }),
    ];
  },
});
