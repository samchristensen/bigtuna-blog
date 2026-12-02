"use client";

import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

/** Signs out, then goes to `redirectTo` (default: home). */
export function SignOutButton({ redirectTo = "/" }: { redirectTo?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="cursor-pointer text-sm text-muted underline decoration-border underline-offset-4 hover:text-fg hover:decoration-accent"
      onClick={async () => {
        await authClient.signOut();
        router.push(redirectTo);
        router.refresh();
      }}
    >
      Sign out
    </button>
  );
}
