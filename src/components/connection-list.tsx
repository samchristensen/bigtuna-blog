"use client";

import { useState } from "react";
import { disconnectAssistantAction } from "@/app/(site)/account/actions";
import { callAction } from "@/lib/action-result";
import type { ConnectionRow } from "@/lib/connections";

const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

/**
 * The signed-in person's connected assistants (lib/connections.ts), each with Disconnect. Used on the
 * public /account page and in the admin's Account page; `buttonClass` follows the surrounding style.
 */
export function ConnectionList({ connections, buttonClass }: { connections: ConnectionRow[]; buttonClass: string }) {
  const [rows, setRows] = useState(connections);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function disconnect(clientId: string) {
    setBusy(clientId);
    setError(null);
    const res = await callAction(disconnectAssistantAction(clientId));
    setBusy(null);
    if (!res.ok) return setError(res.error);
    setRows((r) => r.filter((c) => c.clientId !== clientId));
  }

  if (rows.length === 0) return <p className="text-sm text-muted">No assistants are connected.</p>;
  return (
    <div className="grid gap-3">
      <ul className="grid gap-3">
        {rows.map((c) => (
          <li key={c.clientId} className="flex items-start justify-between gap-3">
            <div className="min-w-0 text-sm">
              <p className="font-medium [overflow-wrap:anywhere]">{c.name || "Unnamed app"}</p>
              <p className="text-muted [overflow-wrap:anywhere]">
                Sends to {c.returnHost} · {c.canDraft ? "reads and drafts" : "reads"} · connected {day.format(new Date(c.connectedAt))}
              </p>
            </div>
            <button type="button" disabled={busy !== null} onClick={() => disconnect(c.clientId)} className={`${buttonClass} shrink-0`}>
              {busy === c.clientId ? "Disconnecting…" : "Disconnect"}
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-sm text-accent">
          {error}
        </p>
      )}
    </div>
  );
}
