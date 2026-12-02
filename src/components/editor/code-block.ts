import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { common, createLowlight } from "lowlight";

export const lowlight = createLowlight(common);
const LANGUAGES = lowlight.listLanguages().sort();
const INDENT = "  ";

function asLanguage(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Tab / Shift-Tab: insert, indent or outdent by two spaces. Returns false when nothing applies. */
function shiftIndent(view: EditorView, outdent: boolean): boolean {
  const { state } = view;
  const { $from, $to, empty } = state.selection;
  if ($from.parent !== $to.parent) return false;
  if (empty && !outdent) {
    view.dispatch(state.tr.insertText(INDENT).scrollIntoView());
    return true;
  }
  const text = $from.parent.textContent;
  const base = $from.start();
  const first = $from.parentOffset === 0 ? 0 : text.lastIndexOf("\n", $from.parentOffset - 1) + 1;
  const end = $to.parentOffset;
  const starts = [first];
  for (let nl = text.indexOf("\n", first); nl !== -1 && nl + 1 < end; nl = text.indexOf("\n", nl + 1)) starts.push(nl + 1);
  const tr = state.tr;
  for (const s of starts.reverse()) {
    if (!outdent) {
      tr.insertText(INDENT, base + s);
      continue;
    }
    const lead = /^( {1,2}|\t)/.exec(text.slice(s, s + 2));
    if (lead) tr.delete(base + s, base + s + lead[0].length);
  }
  if (!tr.docChanged) return outdent;
  view.dispatch(tr.scrollIntoView());
  return true;
}

export const CodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const dom = document.createElement("pre");
      const select = document.createElement("select");
      select.className = "pe-code-lang";
      select.contentEditable = "false";
      select.setAttribute("aria-label", "Code language");
      const code = document.createElement("code");
      code.className = "hljs";
      dom.append(select, code);

      const fill = (language: string) => {
        select.replaceChildren();
        const options = ["", ...LANGUAGES, ...(language && !LANGUAGES.includes(language) ? [language] : [])];
        for (const value of options) {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = value || "auto";
          select.append(option);
        }
        select.value = language;
      };
      let current = asLanguage(node.attrs.language);
      fill(current);

      select.addEventListener("change", () => {
        const pos = getPos();
        if (pos === undefined) return;
        const language = select.value || null;
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, language }));
        editor.view.focus();
      });

      return {
        dom,
        contentDOM: code,
        update(updated) {
          if (updated.type.name !== "codeBlock") return false;
          node = updated;
          const language = asLanguage(updated.attrs.language);
          if (language !== current) {
            current = language;
            fill(language);
          }
          return true;
        },
        stopEvent: (event) => select.contains(event.target as globalThis.Node),
        ignoreMutation: (mutation) => !code.contains(mutation.target),
      };
    };
  },

  addProseMirrorPlugins() {
    // Esc then Tab leaves the block instead of indenting (keyboard users would otherwise be trapped).
    let released = false;
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        key: new PluginKey("codeBlockIndent"),
        props: {
          handleKeyDown(view, event) {
            if (view.state.selection.$from.parent.type.name !== "codeBlock") {
              released = false;
              return false;
            }
            if (event.key === "Escape") {
              released = true;
              return false;
            }
            const plain = !event.metaKey && !event.ctrlKey && !event.altKey;
            if (event.key === "Tab" && plain) {
              if (released) {
                released = false;
                return false;
              }
              return shiftIndent(view, event.shiftKey);
            }
            released = false;
            return false;
          },
        },
      }),
    ];
  },
}).configure({ lowlight, defaultLanguage: null });
