import { mergeAttributes, Node } from "@tiptap/core";

/**
 * An outline note from the writing assistant, between the owner's paragraphs (see `beat` in
 * lib/editor/schema.ts). Editor-only: the renderers drop it and publishing refuses while one is left.
 */
export const Beat = Node.create({
  name: "beat",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      // The outline section this note belongs to (lib/outline.ts), so the assistant edits it in place.
      section: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-section"),
        renderHTML: (attrs) => (attrs.section ? { "data-section": attrs.section } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div.pe-beat > span.pe-beat-label", ignore: true }, { tag: "div.pe-beat" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ class: "pe-beat" }, HTMLAttributes), 0];
  },

  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement("div");
      dom.className = "pe-beat";
      if (node.attrs.section) dom.dataset.section = node.attrs.section;
      const label = document.createElement("span");
      label.className = "pe-beat-label";
      label.contentEditable = "false";
      label.textContent = "Outline note · not published";
      const contentDOM = document.createElement("div");
      dom.append(label, contentDOM);
      return {
        dom,
        contentDOM,
        update(updated) {
          if (updated.type.name !== "beat") return false;
          if (updated.attrs.section) dom.dataset.section = updated.attrs.section;
          else delete dom.dataset.section;
          return true;
        },
        ignoreMutation: (mutation) => !contentDOM.contains(mutation.target),
      };
    };
  },
});
