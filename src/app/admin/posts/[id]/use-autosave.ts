import { useCallback, useEffect, useRef, useState } from "react";
import { callAction } from "@/lib/action-result";
import type { JSONContent } from "@/lib/editor/schema";
import { savePostAction } from "../../actions";

/** The post's editable fields, everything autosave sends besides the content. */
export type PostFields = {
  title: string;
  description: string;
  slug: string;
  visibility: "public" | "private";
  tags: string[];
  invites: string[];
  isProject: boolean;
  /** Empty string when unset; the server stores null. */
  repoUrl: string;
  liveUrl: string;
  stack: string[];
  coverImage: string | null;
  seriesId: string | null;
  seriesPosition: number | null;
};
export type SaveState = "saved" | "dirty" | "saving" | "error";

const AUTOSAVE_MS = 800;

/**
 * Saves the post AUTOSAVE_MS after the last edit, one request at a time and in order. A failed save
 * keeps the post dirty: the next edit or `flush` sends it again, and leaving the page asks first (as it
 * does while a save or an `uploading` upload is in flight). Leaving through an in-app link saves at once.
 *
 * `flush` saves now and resolves to whether everything is saved; it never rejects. `setError` receives
 * each failed save's message and null after a success; it must be stable (a state setter).
 */
export function useAutosave({
  postId,
  initialFields,
  initialContent,
  uploading,
  setError,
}: {
  postId: string;
  initialFields: PostFields;
  initialContent: JSONContent;
  uploading: boolean;
  setError: (error: string | null) => void;
}) {
  const [fields, setFields] = useState(initialFields);
  const [saveState, setSaveState] = useState<SaveState>("saved");

  // Refs hold the latest values so the debounced save never sees stale state.
  const fieldsRef = useRef(fields);
  const contentRef = useRef(initialContent);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Every link resolves (callAction turns a failed request into a result), so one failure never stops later saves.
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const dirty = useRef(false); // edits not sent yet, or sent and not saved
  const inFlight = useRef(false);
  // A human change (typing, a field) not covered by a finished save. Accepting an assistant's edit does not set it.
  const humanDirty = useRef(false);

  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    chain.current = chain.current.then(async () => {
      if (!dirty.current) return true;
      dirty.current = false;
      // This save covers the human edits made so far; ones that land while it is in flight set the flag again.
      const author = humanDirty.current ? "human" : "agent";
      humanDirty.current = false;
      inFlight.current = true;
      setSaveState("saving");
      const res = await callAction(savePostAction(postId, { ...fieldsRef.current, content: contentRef.current, author }));
      inFlight.current = false;
      if (!res.ok) {
        dirty.current = true;
        if (author === "human") humanDirty.current = true;
        setSaveState("error");
        setError(res.error);
        return false;
      }
      setError(null);
      if (res.slug !== fieldsRef.current.slug && !dirty.current) {
        fieldsRef.current = { ...fieldsRef.current, slug: res.slug };
        setFields(fieldsRef.current);
      }
      setSaveState(dirty.current ? "dirty" : "saved");
      return true;
    });
    return chain.current;
  }, [postId, setError]);

  const schedule = useCallback(() => {
    dirty.current = true;
    setSaveState((s) => (s === "saving" ? s : "dirty"));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
  }, [flush]);

  const update = useCallback(
    (patch: Partial<PostFields>) => {
      fieldsRef.current = { ...fieldsRef.current, ...patch };
      setFields(fieldsRef.current);
      humanDirty.current = true;
      schedule();
    },
    [schedule],
  );

  const onContent = useCallback(
    (doc: JSONContent, change: { byAgent: boolean }) => {
      contentRef.current = doc;
      if (!change.byAgent) humanDirty.current = true;
      schedule();
    },
    [schedule],
  );

  /** Takes values the server has already stored (the slug a publish settled on) without saving again. */
  const applySaved = useCallback((patch: Partial<PostFields>) => {
    fieldsRef.current = { ...fieldsRef.current, ...patch };
    setFields(fieldsRef.current);
  }, []);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty.current || inFlight.current || uploading) e.preventDefault();
    };
    addEventListener("beforeunload", onBeforeUnload);
    return () => removeEventListener("beforeunload", onBeforeUnload);
  }, [uploading]);

  // Leaving through an in-app link (Posts, Stats) unmounts the editor: save pending changes now
  // instead of dropping them with the autosave timer.
  useEffect(
    () => () => {
      if (dirty.current) void flush();
    },
    [flush],
  );

  return { fields, update, onContent, applySaved, flush, saveState };
}
