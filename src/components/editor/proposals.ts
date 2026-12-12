import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { editOps, locate, textAt, type ProposedEdit } from "@/lib/edits";

/**
 * The writing assistant's proposed edits, shown in the text like suggestions in Google Docs: deleted words
 * struck through, inserted words in green, a ✓ / ✗ after each edit. They are decorations only, so the
 * stored document never holds a suggestion; accepting is an ordinary transaction (autosave, undo).
 *
 * Pending edits follow the text as the owner types elsewhere (position mapping). An edit whose quoted
 * text the owner changed is dropped silently.
 */

/** One pending edit: `from`..`to` surrounds `find` in the current document. */
export type Hunk = { id: string; from: number; to: number; find: string; replace: string; why?: string };

type State = { hunks: Hunk[]; /** The edit the review bar last moved to. */ current: string | null };
type Meta = {
  add?: Hunk[];
  remove?: string[];
  current?: string | null;
  /** Set when the owner accepted or rejected the removed edits (as opposed to the text changing under them). */
  decided?: "accepted" | "rejected";
};

export const proposalsKey = new PluginKey<State>("proposals");

const byPosition = (a: Hunk, b: Hunk) => a.from - b.from;

function buildActions(editor: Editor, hunk: Hunk): HTMLElement {
  const wrap = document.createElement("span");
  wrap.className = "pe-hunk-actions";
  wrap.contentEditable = "false";
  const button = (kind: "accept" | "reject") => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `pe-hunk-btn pe-hunk-${kind}`;
    b.textContent = kind === "accept" ? "✓" : "✗";
    const label = kind === "accept" ? "Accept edit" : "Reject edit";
    b.setAttribute("aria-label", label);
    b.title = hunk.why ? `${label}: ${hunk.why}` : label;
    // Keep the editor's focus and selection while the button is pressed.
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", (e) => {
      e.preventDefault();
      if (kind === "accept") acceptProposal(editor, hunk.id);
      else rejectProposal(editor, hunk.id);
    });
    return b;
  };
  wrap.append(button("accept"), button("reject"));
  return wrap;
}

export const Proposals = Extension.create({
  name: "proposals",

  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin<State>({
        key: proposalsKey,
        state: {
          init: () => ({ hunks: [], current: null }),
          apply(tr, state) {
            const meta = tr.getMeta(proposalsKey) as Meta | undefined;
            // Nothing pending and nothing added: typing must not make a new state (the review bar compares by identity).
            if ((!meta && !tr.docChanged) || (state.hunks.length === 0 && !meta?.add?.length)) return state;
            let { hunks, current } = state;
            if (meta?.remove?.length) hunks = hunks.filter((h) => !meta.remove!.includes(h.id));
            if (tr.docChanged && hunks.length) {
              hunks = hunks.flatMap((h) => {
                const from = tr.mapping.map(h.from, 1);
                const to = tr.mapping.map(h.to, -1);
                return textAt(tr.doc, from, to) === h.find ? [{ ...h, from, to }] : [];
              });
            }
            if (meta?.add?.length) hunks = [...hunks, ...meta.add];
            if (meta && "current" in meta) current = meta.current ?? null;
            if (current && !hunks.some((h) => h.id === current)) current = null;
            return { hunks: [...hunks].sort(byPosition), current };
          },
        },
        props: {
          decorations(state) {
            const { hunks, current } = proposalsKey.getState(state) ?? { hunks: [], current: null };
            if (hunks.length === 0) return DecorationSet.empty;
            const decos: Decoration[] = [];
            for (const h of hunks) {
              decos.push(
                Decoration.inline(h.from, h.to, {
                  class: h.id === current ? "pe-hunk pe-hunk-current" : "pe-hunk",
                  "data-proposal": h.id,
                }),
              );
              editOps(h.from, h.find, h.replace).forEach((op, i) => {
                if (op.kind === "del") decos.push(Decoration.inline(op.from, op.to, { class: "pe-del" }));
                else {
                  decos.push(
                    Decoration.widget(
                      op.at,
                      () => {
                        const ins = document.createElement("ins");
                        ins.className = "pe-ins";
                        ins.textContent = op.text;
                        return ins;
                      },
                      { side: 1, marks: [], ignoreSelection: true, key: `${h.id}:ins:${i}:${op.text}` },
                    ),
                  );
                }
              });
              decos.push(
                Decoration.widget(h.to, () => buildActions(editor, h), {
                  // After any inserted text at the same position.
                  side: 2,
                  marks: [],
                  ignoreSelection: true,
                  stopEvent: () => true,
                  key: `${h.id}:actions:${h.why ?? ""}`,
                }),
              );
            }
            return DecorationSet.create(state.doc, decos);
          },
        },
      }),
    ];
  },
});

/* --------------------------------- helpers -------------------------------- */

const withMeta = (tr: Transaction, meta: Meta) => tr.setMeta(proposalsKey, meta);

/** What the transaction says about proposals (added, removed, decided), if anything. */
export const proposalMeta = (tr: Transaction): Meta | undefined => tr.getMeta(proposalsKey) as Meta | undefined;

/** True when the transaction accepts proposed edits: its text change is the assistant's. */
export const acceptedIn = (tr: Transaction): boolean => proposalMeta(tr)?.decided === "accepted";

/** The pending edits, in document order. */
export function pendingProposals(editor: Editor): Hunk[] {
  return proposalsKey.getState(editor.state)?.hunks ?? [];
}

/** The edit the review bar last moved to, if it is still pending. */
export function currentProposal(editor: Editor): string | null {
  return proposalsKey.getState(editor.state)?.current ?? null;
}

/**
 * Shows the edits in the text. Those that no longer match exactly once, or overlap another, are skipped.
 * Never changes the document.
 */
export function proposeEdits(
  editor: Editor,
  edits: ProposedEdit[],
): { placed: number; unplaced: number; unplacedIds: string[] } {
  const taken = pendingProposals(editor).map((h) => ({ from: h.from, to: h.to }));
  const add: Hunk[] = [];
  const unplacedIds: string[] = [];
  for (const edit of edits) {
    const at = locate(editor.state.doc, edit.find);
    if (at === "missing" || at === "ambiguous" || taken.some((t) => t.from < at.to && at.from < t.to)) {
      unplacedIds.push(edit.id);
      continue;
    }
    taken.push(at);
    add.push({ id: edit.id, from: at.from, to: at.to, find: edit.find, replace: edit.replace, why: edit.why });
  }
  if (add.length) editor.view.dispatch(withMeta(editor.state.tr, { add }).setMeta("addToHistory", false));
  return { placed: add.length, unplaced: unplacedIds.length, unplacedIds };
}

function applyHunks(editor: Editor, ids: string[] | "all") {
  const hunks = pendingProposals(editor).filter((h) => ids === "all" || ids.includes(h.id));
  if (hunks.length === 0) return;
  const tr = editor.state.tr;
  // Hunks and their ops are in document order and do not overlap; each position is mapped through the steps so far.
  for (const h of hunks) {
    for (const op of editOps(h.from, h.find, h.replace)) {
      if (op.kind === "del") tr.delete(tr.mapping.map(op.from), tr.mapping.map(op.to));
      else tr.insertText(op.text, tr.mapping.map(op.at));
    }
  }
  withMeta(tr, { remove: hunks.map((h) => h.id), decided: "accepted" });
  editor.view.dispatch(tr);
}

export const acceptProposal = (editor: Editor, id: string) => applyHunks(editor, [id]);
export const acceptAllProposals = (editor: Editor) => applyHunks(editor, "all");

function dropHunks(editor: Editor, ids: string[]) {
  if (ids.length === 0) return;
  editor.view.dispatch(withMeta(editor.state.tr, { remove: ids, decided: "rejected" }).setMeta("addToHistory", false));
}

export const rejectProposal = (editor: Editor, id: string) => dropHunks(editor, [id]);
export const rejectAllProposals = (editor: Editor) => dropHunks(editor, pendingProposals(editor).map((h) => h.id));

/** Marks the edit as the current one, puts the cursor at its start and scrolls it to the middle of the screen. */
export function focusProposal(editor: Editor, id: string) {
  const hunk = pendingProposals(editor).find((h) => h.id === id);
  if (!hunk) return;
  const { state, view } = editor;
  const tr = withMeta(state.tr, { current: id }).setMeta("addToHistory", false);
  tr.setSelection(TextSelection.create(tr.doc, hunk.from));
  view.dispatch(tr);
  const { node } = view.domAtPos(hunk.from);
  const el = node instanceof HTMLElement ? node : node.parentElement;
  const target = view.dom.querySelector<HTMLElement>(`[data-proposal="${CSS.escape(id)}"]`) ?? el;
  target?.scrollIntoView({ block: "center", behavior: "smooth" });
}
