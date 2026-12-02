export type ShortcutSection = {
  title: string;
  items: { label: string; keys: string[] }[];
};

type Entry = { id: number; section: ShortcutSection };

let entries: Entry[] = [];
let nextId = 0;
let snapshot: ShortcutSection[] = [];
const listeners = new Set<() => void>();

function emit() {
  snapshot = entries.map((e) => e.section);
  listeners.forEach((l) => l());
}

/** Pages register extra sections for the `?` overlay. Returns an unregister function. */
export function registerShortcutSection(section: ShortcutSection) {
  const id = nextId++;
  entries = [...entries, { id, section }];
  emit();
  return () => {
    entries = entries.filter((e) => e.id !== id);
    emit();
  };
}

export const subscribeShortcutSections = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};
export const getShortcutSections = () => snapshot;

/** True when a key press is going into a text field, so single-key shortcuts must ignore it. */
export function isTyping(el: EventTarget | null) {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}
