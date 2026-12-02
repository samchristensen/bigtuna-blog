/** What every server action returns: `{ ok: true, ...data }`, or a message fit to show the user. */
export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/**
 * Awaits a server action call from a client component. The call itself rejects when the server cannot
 * be reached (offline, a 5xx, an action id gone stale after a deploy); that becomes an error result,
 * so callers handle one shape and never leave a pending state stuck.
 */
export function callAction<R extends ActionResult>(call: Promise<R>): Promise<R | { ok: false; error: string }> {
  return call.catch(() => ({ ok: false, error: "Couldn't reach the server. Try again." }));
}
