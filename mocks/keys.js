// Global shortcuts for the mocks. In the real app these become a small client component.
(() => {
  const routes = {
    h: "index.html", w: "blogs.html#all", p: "blogs.html#projects", a: "about.html",
  };
  const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  const help = document.getElementById("keys");

  const go = (key) => {
    const tile = document.querySelector(`.tile[data-key="${key}"]`);
    const url = routes[key];
    if (tile) { tile.classList.add("press"); setTimeout(() => (location.href = url), 160); }
    else location.href = url;
  };

  if (help) help.addEventListener("click", (e) => { if (e.target === help) help.hidden = true; });

  addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Escape") { if (help) help.hidden = true; document.activeElement?.blur?.(); return; }
    if (typing(e.target)) return;
    if (e.key === "?") { if (help) help.hidden = !help.hidden; return; }
    const k = e.key.toLowerCase();
    if (k === "t") { document.getElementById("theme")?.click(); return; }
    if (routes[k]) { e.preventDefault(); go(k); }
  });
})();
