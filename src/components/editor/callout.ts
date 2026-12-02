import { mergeAttributes, Node } from "@tiptap/core";
import type { CalloutKind } from "@/lib/editor/schema";

export const CALLOUT_KINDS: readonly CalloutKind[] = ["note", "tip", "warning"];
const LABELS: Record<CalloutKind, string> = { note: "Note", tip: "Tip", warning: "Warning" };

function asKind(value: unknown): CalloutKind {
  return CALLOUT_KINDS.includes(value as CalloutKind) ? (value as CalloutKind) : "note";
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callout: {
      setCallout: (kind?: CalloutKind) => ReturnType;
    };
  }
}

export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      kind: {
        default: "note",
        parseHTML: (el) => asKind(el.getAttribute("data-kind")),
        renderHTML: (attrs) => ({ "data-kind": asKind(attrs.kind) }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div.callout" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ class: "callout" }, HTMLAttributes), 0];
  },

  addCommands() {
    return {
      setCallout:
        (kind = "note") =>
        ({ commands }) =>
          commands.wrapIn(this.name, { kind }),
    };
  },

  addNodeView() {
    return ({ node, getPos, editor }) => {
      const dom = document.createElement("div");
      dom.className = "callout";
      dom.dataset.kind = asKind(node.attrs.kind);

      // Same DOM as the published page: a leading label, then the blocks. The label hosts the kind switcher.
      const label = document.createElement("span");
      label.className = "callout-label";
      label.contentEditable = "false";
      const select = document.createElement("select");
      select.className = "pe-callout-kind";
      select.setAttribute("aria-label", "Callout type");
      for (const kind of CALLOUT_KINDS) {
        const option = document.createElement("option");
        option.value = kind;
        option.textContent = LABELS[kind];
        select.append(option);
      }
      // Sized to the selected label (a native select otherwise reserves room for the longest option).
      const fit = (kind: CalloutKind) => {
        select.value = kind;
        select.style.width = `calc(${LABELS[kind].length}ch + ${LABELS[kind].length * 0.06}em + 6px)`;
      };
      fit(asKind(node.attrs.kind));
      select.addEventListener("change", () => {
        const pos = getPos();
        if (pos === undefined) return;
        const kind = asKind(select.value);
        fit(kind);
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { kind }));
        editor.view.focus();
      });
      label.append(select);

      const contentDOM = document.createElement("div");
      contentDOM.className = "pe-callout-body";
      dom.append(label, contentDOM);

      return {
        dom,
        contentDOM,
        update(updated) {
          if (updated.type.name !== "callout") return false;
          const kind = asKind(updated.attrs.kind);
          dom.dataset.kind = kind;
          fit(kind);
          return true;
        },
        stopEvent: (event) => label.contains(event.target as globalThis.Node),
        ignoreMutation: (mutation) => !contentDOM.contains(mutation.target),
      };
    };
  },
});
