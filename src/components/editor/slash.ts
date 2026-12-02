import { Extension, type Editor } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion, { type SuggestionProps } from "@tiptap/suggestion";
import { filterSlashItems, type SlashItem } from "./slash-items";

export type AnchorRect = () => { left: number; top: number; bottom: number } | null;

export interface SlashState {
  query: string;
  items: SlashItem[];
  index: number;
  anchor: AnchorRect;
  select: (item: SlashItem) => void;
}

interface EmbedPromptState {
  anchor: AnchorRect;
}

interface SlashSnapshot {
  slash: SlashState | null;
  embedPrompt: EmbedPromptState | null;
}

export const slashKey = new PluginKey("slashCommand");

const CLOSED: SlashSnapshot = { slash: null, embedPrompt: null };

/** Viewport coordinates of the `/` that opened the menu (live: re-evaluated on every render). */
function anchorAt(props: SuggestionProps<SlashItem, SlashItem>): AnchorRect {
  return () => {
    try {
      const c = props.editor.view.coordsAtPos(props.range.from);
      return { left: c.left, top: c.top, bottom: c.bottom };
    } catch {
      return null;
    }
  };
}

/** Bridges the Suggestion plugin (imperative, inside ProseMirror) to the React menu via an external store. */
export class SlashController {
  private snapshot: SlashSnapshot = CLOSED;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  getServerSnapshot = () => CLOSED;

  private set(next: Partial<SlashSnapshot>) {
    this.snapshot = { ...this.snapshot, ...next };
    this.listeners.forEach((l) => l());
  }

  start(props: SuggestionProps<SlashItem, SlashItem>) {
    this.set({
      slash: { query: props.query, items: props.items, index: 0, anchor: anchorAt(props), select: props.command },
    });
  }

  update(props: SuggestionProps<SlashItem, SlashItem>) {
    const prev = this.snapshot.slash;
    const sameItems = prev && prev.items.length === props.items.length && prev.items.every((it, i) => it === props.items[i]);
    this.set({
      slash: {
        query: props.query,
        items: props.items,
        index: sameItems && prev ? prev.index : 0,
        anchor: anchorAt(props),
        select: props.command,
      },
    });
  }

  close() {
    if (this.snapshot.slash) this.set({ slash: null });
  }

  setIndex(index: number) {
    const slash = this.snapshot.slash;
    if (slash && slash.index !== index) this.set({ slash: { ...slash, index } });
  }

  /** Returns true when the key was consumed. */
  onKeyDown(event: KeyboardEvent): boolean {
    const slash = this.snapshot.slash;
    if (!slash || event.isComposing) return false;
    const n = slash.items.length;
    switch (event.key) {
      case "ArrowDown":
        if (!n) return false; // nothing to move through (the palette may be hidden): the caret moves instead
        this.setIndex((slash.index + 1) % n);
        return true;
      case "ArrowUp":
        if (!n) return false;
        this.setIndex((slash.index - 1 + n) % n);
        return true;
      case "Home":
        if (n) this.setIndex(0);
        return n > 0;
      case "End":
        if (n) this.setIndex(n - 1);
        return n > 0;
      case "Enter":
      case "Tab":
        if (!n) return false;
        slash.select(slash.items[slash.index]);
        return true;
      default:
        return false;
    }
  }

  askEmbed(editor: Editor) {
    this.set({
      embedPrompt: {
        anchor: () => {
          const c = editor.view.coordsAtPos(editor.state.selection.from);
          return { left: c.left, top: c.top, bottom: c.bottom };
        },
      },
    });
  }

  closeEmbedPrompt() {
    if (this.snapshot.embedPrompt) this.set({ embedPrompt: null });
  }
}

export const SlashCommand = Extension.create<{ controller: SlashController }>({
  name: "slashCommand",

  addProseMirrorPlugins() {
    const { controller } = this.options;
    return [
      Suggestion<SlashItem, SlashItem>({
        pluginKey: slashKey,
        editor: this.editor,
        char: "/",
        allowSpaces: true, // "/heading 2" must keep filtering; the menu hides itself when nothing matches
        allow: ({ state, range }) => state.doc.resolve(range.from).parent.type.name !== "codeBlock",
        items: ({ query }) => filterSlashItems(query),
        command: ({ editor, range, props }) => {
          editor.chain().focus().deleteRange(range).run();
          props.run({ editor, askEmbed: () => controller.askEmbed(editor) });
        },
        render: () => ({
          onStart: (props) => controller.start(props),
          onUpdate: (props) => controller.update(props),
          onKeyDown: ({ event }) => controller.onKeyDown(event),
          onExit: () => controller.close(),
        }),
      }),
    ];
  },
});
