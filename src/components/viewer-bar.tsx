import Link from "next/link";
import { getViewer } from "@/lib/session";
import { SignOutButton } from "./sign-out-button";

/** "Signed in as ..." strip, shown only to signed-in readers and the owner. */
export async function ViewerBar() {
  const viewer = await getViewer();
  if (!viewer) return null;
  return (
    <aside aria-label="Your account" className="mt-6 flex items-center justify-between gap-3 rounded-[10px] border border-border px-3 py-2 text-[13px] text-muted">
      <span className="min-w-0 truncate">
        Signed in as <b className="font-medium text-accent">{viewer.email}</b>
      </span>
      <span className="flex shrink-0 items-center gap-3">
        {viewer.isOwner && (
          <Link href="/admin" className="underline decoration-border underline-offset-4 hover:text-fg hover:decoration-accent">
            Admin
          </Link>
        )}
        <SignOutButton />
      </span>
    </aside>
  );
}
