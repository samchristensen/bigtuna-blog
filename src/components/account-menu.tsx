"use client";

import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { SignOutButton } from "./sign-out-button";
import { useToggleTheme } from "./theme-toggle";

const item = "block w-full rounded-md px-2.5 py-1.5 text-left text-sm text-muted no-underline hover:bg-surface hover:text-fg";

/**
 * Header avatar for a signed-in viewer and a menu with the full address, sign out, and (on phones,
 * where the header has no room) Admin and the theme toggle. Readers also see their address next to
 * the avatar from md up; the owner's header already carries Admin, so the owner gets a ringed avatar only.
 */
export function AccountMenu({ email, isOwner }: { email: string; isOwner: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const theme = useToggleTheme();

  // Close when hidden: the site keeps visited routes in the DOM (<Activity>), and the menu must not
  // still be open when the viewer comes back.
  useLayoutEffect(() => () => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Signed in as ${email}${isOwner ? " (owner)" : ""}`}
        title={email}
        onClick={() => setOpen((o) => !o)}
        className={
          isOwner
            ? "grid size-8 cursor-pointer place-items-center rounded-full bg-accent-soft text-sm font-semibold uppercase text-accent ring-2 ring-accent transition-opacity hover:opacity-80"
            : "flex h-8 cursor-pointer items-center gap-2 rounded-full border border-border text-sm text-muted transition-colors hover:text-fg md:pl-[3px] md:pr-3"
        }
      >
        {isOwner ? (
          email[0]
        ) : (
          <>
            <span aria-hidden className="grid size-[30px] place-items-center rounded-full bg-accent-soft font-semibold uppercase text-accent md:size-6 md:text-xs">
              {email[0]}
            </span>
            <span aria-hidden className="max-w-48 truncate max-md:hidden">
              {email}
            </span>
          </>
        )}
      </button>
      {open && (
        <div
          id={panelId}
          className="absolute right-0 top-full z-30 mt-2 w-64 rounded-[10px] border border-border bg-bg p-1.5 shadow-lg shadow-fg/10"
        >
          <div className="px-2.5 pb-2 pt-1.5">
            <p className="text-[13px] text-muted">Signed in as</p>
            <p className="font-medium text-fg [overflow-wrap:anywhere]">{email}</p>
            {isOwner && (
              <span className="mt-1.5 inline-block rounded-[5px] border border-accent/40 bg-accent-soft px-[7px] py-0.5 font-mono text-[11px] uppercase tracking-wide text-accent">
                Owner
              </span>
            )}
          </div>
          <div className="border-t border-border pt-1.5">
            {isOwner && (
              <Link href="/admin" onClick={() => setOpen(false)} className={`${item} sm:hidden`}>
                Admin
              </Link>
            )}
            <button type="button" onClick={theme.toggle} className={`${item} cursor-pointer sm:hidden`}>
              {theme.dark ? "Light theme" : "Dark theme"}
            </button>
            {/* Everyone, the owner included, gets the reader's account page; the owner's settings stay in the admin. */}
            <Link href="/account" onClick={() => setOpen(false)} className={item}>
              Your account
            </Link>
            <SignOutButton className={`${item} cursor-pointer`} />
          </div>
        </div>
      )}
    </div>
  );
}
