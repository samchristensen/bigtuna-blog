"use client";

import { useState } from "react";
import type { Outline, OutlineSection } from "@/lib/outline";
import { MAX_POINTS, MAX_SECTIONS } from "@/lib/outline";

const ghost = "cursor-pointer rounded px-1.5 text-muted hover:bg-surface hover:text-fg";
const box = "w-full resize-none bg-transparent outline-none [field-sizing:content] placeholder:text-muted/60";

/**
 * The outline beside the conversation. The assistant rewrites it as you talk; you can edit, remove and
 * add sections and points too (saved when a field loses focus). `onSection` puts one section in the draft.
 */
export function OutlineView({
  outline,
  onChange,
  onCommit,
  onSection,
  streaming,
}: {
  outline: Outline;
  onChange: (next: Outline) => void;
  /** Persist the outline (after an edit is finished). */
  onCommit: (next: Outline) => void;
  onSection?: (section: OutlineSection) => void;
  /** The assistant is rewriting it right now. */
  streaming: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const set = (i: number, section: OutlineSection | null) => {
    const next = section ? outline.map((s, j) => (j === i ? section : s)) : outline.filter((_, j) => j !== i);
    onChange(next);
    return next;
  };

  if (outline.length === 0) {
    return (
      <div className="px-1 py-2 text-sm text-muted">
        <p>No outline yet. Talk an idea through and the assistant will sketch one here as it takes shape.</p>
        <button type="button" className={`${ghost} mt-2 -ml-1.5 text-sm`} onClick={() => onCommit([{ heading: "New section", points: [] }])}>
          + Add a section yourself
        </button>
      </div>
    );
  }

  return (
    <ol
      className={`space-y-3 text-sm transition-opacity ${streaming && !focused ? "opacity-80" : ""}`}
      aria-busy={streaming}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setFocused(false);
        onCommit(outline);
      }}
    >
      {outline.map((section, i) => (
        <li key={i} className="group rounded-lg border border-border bg-bg px-3 py-2">
          <div className="flex items-start gap-1">
            <span className="mt-px w-5 shrink-0 font-mono text-xs leading-5 text-muted">{i + 1}.</span>
            <textarea
              rows={1}
              value={section.heading}
              aria-label={`Section ${i + 1} heading`}
              maxLength={160}
              onChange={(e) => set(i, { ...section, heading: e.target.value.replace(/\n/g, " ") })}
              className={`${box} font-semibold leading-5`}
            />
            <span className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
              {onSection && (
                <button type="button" className={ghost} title="Add this section to the draft" aria-label={`Add section ${i + 1} to the draft`} onClick={() => onSection(section)}>
                  ↘
                </button>
              )}
              <button type="button" className={ghost} title="Remove section" aria-label={`Remove section ${i + 1}`} onClick={() => onCommit(set(i, null))}>
                ×
              </button>
            </span>
          </div>
          {section.points.length > 0 && (
            <ul className="mt-1 space-y-0.5 pl-6">
              {section.points.map((point, k) => (
                <li key={k} className="group/point flex items-start gap-1.5 text-muted">
                  <span aria-hidden className="leading-5">
                    ·
                  </span>
                  <textarea
                    rows={1}
                    value={point}
                    aria-label={`Section ${i + 1}, point ${k + 1}`}
                    maxLength={400}
                    onChange={(e) => set(i, { ...section, points: section.points.map((p, m) => (m === k ? e.target.value.replace(/\n/g, " ") : p)) })}
                    className={`${box} leading-5 text-fg/85`}
                  />
                  <button
                    type="button"
                    className={`${ghost} opacity-0 group-hover/point:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100`}
                    aria-label={`Remove point ${k + 1}`}
                    onClick={() => onCommit(set(i, { ...section, points: section.points.filter((_, m) => m !== k) }))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          {section.points.length < MAX_POINTS && (
            <button
              type="button"
              className={`${ghost} ml-5 mt-0.5 hidden text-xs group-focus-within:inline-block group-hover:inline-block pointer-coarse:inline-block`}
              onClick={() => onChange(outline.map((s, j) => (j === i ? { ...s, points: [...s.points, "New point"] } : s)))}
            >
              + point
            </button>
          )}
        </li>
      ))}
      {outline.length < MAX_SECTIONS && (
        <li>
          <button type="button" className={`${ghost} -ml-1.5 text-xs`} onClick={() => onCommit([...outline, { heading: "New section", points: [] }])}>
            + section
          </button>
        </li>
      )}
    </ol>
  );
}
