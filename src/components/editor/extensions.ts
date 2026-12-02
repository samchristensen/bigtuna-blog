import { Extension, type Editor, type Extensions, type Mark } from "@tiptap/core";
import FileHandler from "@tiptap/extension-file-handler";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import { TableCell, TableHeader, TableKit } from "@tiptap/extension-table";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { Callout } from "./callout";
import { CodeBlock } from "./code-block";
import { Embed } from "./embed";
import { SlashCommand, type SlashController } from "./slash";
import { ImageUpload, uploadImages, type ImageUploadOptions } from "./uploads";

/**
 * Only the node/mark types and attrs listed in `lib/editor/schema.ts` may reach `getJSON()`.
 * StarterKit's Link and OrderedList carry extra attrs (target, rel, class, title, type), so they are
 * re-declared with just the contract attrs; Image is trimmed the same way below.
 */
const Kit = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((ext) => {
      if (ext.name === "link") {
        return (ext as Mark)
          .extend({
            addAttributes() {
              return { href: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute("href") } };
            },
          })
          .configure({
            openOnClick: false,
            autolink: true,
            linkOnPaste: true,
            defaultProtocol: "https",
            // Stored links: http(s), mailto, and the site-relative forms the renderer also accepts.
            isAllowedUri: (url: string) => /^(https?:|mailto:|\/(?!\/)|#)/i.test(url.trim()),
            HTMLAttributes: { rel: "noopener noreferrer nofollow" },
          });
      }
      if (ext.name === "orderedList") {
        return ext.extend({
          addAttributes() {
            return {
              start: {
                default: 1,
                parseHTML: (el: HTMLElement) => (el.hasAttribute("start") ? parseInt(el.getAttribute("start") ?? "", 10) || 1 : 1),
              },
            };
          },
        });
      }
      return ext;
    });
  },
});

// Intrinsic pixel size (from the upload response). Only plain positive integers parse, so pasted HTML
// sized as "100%" or "20em" does not become a bogus pixel size.
const pixelAttr = (name: "width" | "height") => ({
  default: null,
  parseHTML: (el: HTMLElement) => {
    const v = el.getAttribute(name);
    return v && /^[1-9]\d*$/.test(v) ? Number(v) : null;
  },
});

const ContractImage = Image.extend({
  addAttributes() {
    return {
      src: { default: null },
      alt: { default: null },
      title: { default: null },
      width: pixelAttr("width"),
      height: pixelAttr("height"),
    };
  },
}).configure({ inline: false, allowBase64: false });

// TableCell/TableHeader also carry an `align` attr that is not part of the contract.
const cellAttributes = () => ({
  colspan: { default: 1 },
  rowspan: { default: 1 },
  colwidth: {
    default: null,
    parseHTML: (el: HTMLElement) => el.getAttribute("colwidth")?.split(",").map(Number) ?? null,
  },
});
const ContractTableCell = TableCell.extend({ addAttributes: cellAttributes });
const ContractTableHeader = TableHeader.extend({ addAttributes: cellAttributes });

/** Alt+Shift+Up/Down moves the current top-level block (keyboard alternative to the drag handle). */
function moveBlock(editor: Editor, dir: -1 | 1): boolean {
  const { state, view } = editor;
  const { selection, doc } = state;
  const { $from } = selection;
  if ($from.depth < 1) return false;
  const index = $from.index(0);
  const sibling = index + dir;
  if (sibling < 0 || sibling >= doc.childCount) return false;
  const node = doc.child(index);
  const start = $from.before(1);
  const other = doc.child(sibling);
  const tr = state.tr.delete(start, start + node.nodeSize);
  const at = dir < 0 ? start - other.nodeSize : start + other.nodeSize;
  tr.insert(at, node);
  const shift = at - start;
  if (selection instanceof NodeSelection) tr.setSelection(NodeSelection.create(tr.doc, selection.from + shift));
  else if (selection instanceof TextSelection) {
    tr.setSelection(TextSelection.create(tr.doc, selection.anchor + shift, selection.head + shift));
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}

const Shortcuts = Extension.create<{ onLink: () => void }>({
  name: "editorShortcuts",
  addKeyboardShortcuts() {
    return {
      "Mod-k": ({ editor }) => {
        if (editor.state.selection.empty || editor.isActive("codeBlock")) return false;
        this.options.onLink();
        return true;
      },
      "Alt-Shift-ArrowUp": ({ editor }) => moveBlock(editor, -1),
      "Alt-Shift-ArrowDown": ({ editor }) => moveBlock(editor, 1),
    };
  },
});

export interface EditorExtensionOptions {
  controller: SlashController;
  upload: ImageUploadOptions;
  onLink: () => void;
}

export function buildExtensions({ controller, upload, onLink }: EditorExtensionOptions): Extensions {
  return [
    Kit.configure({
      heading: { levels: [2, 3, 4] },
      underline: false,
      codeBlock: false,
      dropcursor: { color: "var(--accent)", width: 2 },
    }),
    CodeBlock,
    ContractImage,
    TableKit.configure({ table: { resizable: true }, tableCell: false, tableHeader: false }),
    ContractTableCell,
    ContractTableHeader,
    Callout,
    Embed,
    Placeholder.configure({
      placeholder: ({ node }) => (node.type.name === "paragraph" ? "Type / for commands" : ""),
    }),
    ImageUpload.configure(upload),
    FileHandler.configure({
      consumePasteEvent: true,
      onDrop: (editor, files, pos) => uploadImages(editor, files, pos),
      onPaste: (editor, files, html) => {
        // Rich content (a copied table, a text selection with an image) wins over the bitmap the OS attaches.
        const text = html ? new DOMParser().parseFromString(html, "text/html").body.textContent?.trim() : "";
        if (html && (text || /<table[\s>]/i.test(html))) {
          editor.commands.insertContent(html);
          return;
        }
        uploadImages(
          editor,
          files.filter((f) => f.type.startsWith("image/")),
        );
      },
    }),
    SlashCommand.configure({ controller }),
    Shortcuts.configure({ onLink }),
  ];
}
