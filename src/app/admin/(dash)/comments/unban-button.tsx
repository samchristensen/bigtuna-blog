"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { unbanEmailAction } from "@/app/admin/actions";

export function UnbanButton({ email }: { email: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      disabled={pending}
      className="cursor-pointer underline decoration-border underline-offset-4 hover:text-fg disabled:opacity-60"
      onClick={async () => {
        setPending(true);
        const res = await unbanEmailAction(email);
        setPending(false);
        if (res.ok) router.refresh();
        else alert(res.error);
      }}
    >
      Unban
    </button>
  );
}
