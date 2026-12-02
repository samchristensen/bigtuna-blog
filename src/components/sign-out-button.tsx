"use client";

import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

const linkStyle = "cursor-pointer text-sm text-muted underline decoration-border underline-offset-4 hover:text-fg hover:decoration-accent";

/** Signs out, then goes to `redirectTo` (default: home). */
export function SignOutButton({ redirectTo = "/", className = linkStyle }: { redirectTo?: string; className?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className={className}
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
