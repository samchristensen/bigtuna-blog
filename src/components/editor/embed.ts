import { mergeAttributes, Node } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { parseEmbedUrl, youtubeId, type EmbedProvider } from "@/lib/editor/schema";

function asProvider(value: unknown): EmbedProvider {
  return value === "youtube" ? "youtube" : "link";
}

/** Same DOM as the published page. The iframe/card are inert in the editor so the block can be selected and dragged. */
function renderEmbed(dom: HTMLElement, url: string, provider: EmbedProvider) {
  dom.dataset.provider = provider;
  dom.replaceChildren();
  const id = provider === "youtube" ? youtubeId(url) : null;
  if (id) {
    const frame = document.createElement("iframe");
    frame.src = `https://www.youtube-nocookie.com/embed/${id}`;
    frame.title = "YouTube video";
    frame.loading = "lazy";
    frame.allowFullscreen = true;
    frame.tabIndex = -1;
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.setAttribute("allow", "accelerometer; encrypted-media; gyroscope; picture-in-picture");
    dom.append(frame);
    return;
  }
  dom.dataset.provider = "link";
  let host = url;
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    /* keep raw url */
  }
  const card = document.createElement("a");
  card.className = "embed-card";
  card.href = url;
  card.tabIndex = -1;
  card.addEventListener("click", (e) => e.preventDefault());
  const hostEl = document.createElement("strong");
  hostEl.className = "embed-host";
  hostEl.textContent = host;
  const urlEl = document.createElement("span");
  urlEl.className = "embed-url";
  urlEl.textContent = url;
  card.append(hostEl, urlEl);
  dom.append(card);
}

export const Embed = Node.create({
  name: "embed",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  // Pasted HTML is re-classified from its URL, so a stored embed is always a valid http(s) URL with its real provider.
  addAttributes() {
    return {
      url: { default: "", parseHTML: (el) => parseEmbedUrl(el.getAttribute("data-url") ?? "")?.url },
      provider: { default: "link", parseHTML: (el) => parseEmbedUrl(el.getAttribute("data-url") ?? "")?.provider },
    };
  },

  parseHTML() {
    return [{ tag: "div.embed[data-url]", getAttrs: (el) => (parseEmbedUrl(el.getAttribute("data-url") ?? "") ? null : false) }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      "div",
      mergeAttributes({ class: "embed", "data-url": node.attrs.url, "data-provider": node.attrs.provider }, HTMLAttributes),
    ];
  },

  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement("div");
      dom.className = "embed";
      dom.contentEditable = "false";
      let shown = "";
      const render = (url: string, provider: EmbedProvider) => {
        const next = `${provider}|${url}`;
        if (next === shown) return;
        shown = next;
        renderEmbed(dom, url, provider);
      };
      render(String(node.attrs.url), asProvider(node.attrs.provider));
      return {
        dom,
        update(updated) {
          if (updated.type.name !== "embed") return false;
          render(String(updated.attrs.url), asProvider(updated.attrs.provider));
          return true;
        },
      };
    };
  },

  /** Pasting a lone http(s) URL into an empty top-level paragraph turns it into an embed. */
  addProseMirrorPlugins() {
    const type = this.type;
    return [
      new Plugin({
        key: new PluginKey("embedPaste"),
        props: {
          handlePaste(view, event) {
            const text = event.clipboardData?.getData("text/plain").trim() ?? "";
            if (!text || /\s/.test(text) || (event.clipboardData?.files.length ?? 0) > 0) return false;
            const { selection } = view.state;
            const { $from } = selection;
            if (!selection.empty || $from.depth !== 1 || $from.parent.type.name !== "paragraph" || $from.parent.content.size > 0) {
              return false;
            }
            const embed = parseEmbedUrl(text);
            if (!embed) return false;
            const tr = view.state.tr.replaceWith($from.before(), $from.after(), type.create(embed));
            view.dispatch(tr.scrollIntoView());
            return true;
          },
        },
      }),
    ];
  },
});
