import type { CSSProperties } from "react";
import type { AnchorRect } from "./slash";

const MARGIN = 8;
const GAP = 6;

/** `position: fixed` placement under (or, if cramped, above) an anchor, clamped to the viewport. */
export function floatingStyle(anchor: AnchorRect, width: number, wantHeight: number): CSSProperties | null {
  const rect = anchor();
  if (!rect) return null;
  const w = Math.min(width, window.innerWidth - MARGIN * 2);
  const left = Math.max(MARGIN, Math.min(rect.left, window.innerWidth - w - MARGIN));
  const below = window.innerHeight - rect.bottom - GAP - MARGIN;
  const above = rect.top - GAP - MARGIN;
  if (below >= Math.min(wantHeight, 220) || below >= above) {
    return { position: "fixed", left, top: rect.bottom + GAP, width: w, maxHeight: Math.max(120, Math.min(wantHeight, below)) };
  }
  return { position: "fixed", left, bottom: window.innerHeight - rect.top + GAP, width: w, maxHeight: Math.max(120, Math.min(wantHeight, above)) };
}
