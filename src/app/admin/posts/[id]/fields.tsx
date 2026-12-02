"use client";

import { useId, useState } from "react";
import { field } from "../../classes";

/** Chips plus a text box: Enter or a comma adds, Backspace on an empty box removes the last. */
export function ChipInput({
  label,
  values,
  onChange,
  normalize,
  max,
  suggestions,
}: {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  normalize: (raw: string) => string;
  max: number;
  suggestions?: string[];
}) {
  const [draft, setDraft] = useState("");
  const listId = useId();

  function add(raw: string) {
    const names = raw.split(",").map(normalize).filter(Boolean);
    if (names.length) onChange([...new Set([...values, ...names])].slice(0, max));
    setDraft("");
  }

  return (
    <>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {values.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-0.5 text-[12.5px]">
            {v}
            <button
              type="button"
              aria-label={`Remove ${label.toLowerCase()} ${v}`}
              className="cursor-pointer text-muted hover:text-fg"
              onClick={() => onChange(values.filter((x) => x !== v))}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <input
        value={draft}
        list={suggestions ? listId : undefined}
        onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setDraft(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add(draft);
          } else if (e.key === "Backspace" && !draft && values.length) {
            onChange(values.slice(0, -1));
          }
        }}
        onBlur={() => add(draft)}
        placeholder={`Add ${label.toLowerCase()}, press Enter`}
        aria-label={`Add ${label.toLowerCase()}`}
        className={field}
      />
      {suggestions && (
        <datalist id={listId}>
          {suggestions
            .filter((s) => !values.includes(s))
            .map((s) => (
              <option key={s} value={s} />
            ))}
        </datalist>
      )}
    </>
  );
}

export function UrlField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const bad = value.trim() !== "" && !/^https:\/\/\S+$/.test(value.trim());
  return (
    <label className="block text-[13px] text-muted">
      {label}
      <input
        type="url"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="https://"
        aria-invalid={bad}
        className={`${field} mt-1 text-fg`}
        spellCheck={false}
      />
      {bad && <span className="mt-1 block text-accent">Use a full https:// link. Saves fail until it is.</span>}
    </label>
  );
}
