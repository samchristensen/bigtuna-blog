/*
 * Class strings for the admin's buttons and inputs, shared by its server pages and client forms (the
 * editor included). Kept apart from (dash)/ui.tsx, which imports server-only modules.
 */

export const primaryButton =
  "inline-flex cursor-pointer items-center justify-center rounded-lg border border-fg bg-fg px-3.5 py-1.5 text-sm font-medium text-bg no-underline disabled:opacity-60";
export const secondaryButton =
  "inline-flex cursor-pointer items-center justify-center rounded-lg border border-border px-3.5 py-1.5 text-sm font-medium no-underline hover:border-muted disabled:opacity-60";
/** Text inputs, selects and textareas. */
export const field =
  "w-full min-w-0 rounded-lg border border-border bg-bg px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 aria-invalid:border-accent";
