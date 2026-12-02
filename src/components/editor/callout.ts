import { mergeAttributes, Node } from "@tiptap/core";
import { asCalloutKind, CALLOUT_LABELS, type CalloutKind } from "@/lib/editor/schema";

export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      kind: {
        default: "note",
        parseHTML: (el) => asCalloutKind(el.getAttribute("data-kind")),
        renderHTML: (attrs) => ({ "data-kind": asCalloutKind(attrs.kind) }),
      },
    };
  },

  parseHTML() {
    // The published page's label is presentation (the kind attr carries it); parsing it would add a "Tip" paragraph.
    return [{ tag: "div.callout > span.callout-label", ignore: true }, { tag: "div.callout" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ class: "callout" }, HTMLAttributes), 0];
  },

  addNodeView() {
    return ({ node, getPos, editor }) => {
      const dom = document.createElement("div");
      dom.className = "callout";
      dom.dataset.kind = asCalloutKind(node.attrs.kind);

      // Same DOM as the published page: a leading label, then the blocks. The label hosts the kind switcher.
      const label = document.createElement("span");
      label.className = "callout-label";
      label.contentEditable = "false";
      const select = document.createElement("select");
      select.className = "pe-callout-kind";
      select.setAttribute("aria-label", "Callout type");
      for (const [kind, text] of Object.entries(CALLOUT_LABELS)) {
        const option = document.createElement("option");
        option.value = kind;
        option.textContent = text;
        select.append(option);
      }
      // Sized to the selected label (a native select otherwise reserves room for the longest option).
      const fit = (kind: CalloutKind) => {
        const text = CALLOUT_LABELS[kind];
        select.value = kind;
        select.style.width = `calc(${text.length}ch + ${text.length * 0.06}em + 6px)`;
      };
      fit(asCalloutKind(node.attrs.kind));
      select.addEventListener("change", () => {
        const pos = getPos();
        if (pos === undefined) return;
        const kind = asCalloutKind(select.value);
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
          const kind = asCalloutKind(updated.attrs.kind);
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
