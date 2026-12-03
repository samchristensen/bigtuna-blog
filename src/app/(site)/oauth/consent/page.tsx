import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { auth } from "@/lib/auth";
import { hostOf } from "@/lib/connections";
import { SCOPE_LABELS, WRITE_SCOPE } from "@/lib/oauth-scopes";
import { isBanned } from "@/lib/people";
import { getViewer } from "@/lib/session";
import { ConsentButtons } from "./consent-buttons";

export const metadata: Metadata = { title: "Connect an assistant", robots: { index: false } };

export default function ConsentPage({ searchParams }: PageProps<"/oauth/consent">) {
  return (
    <div className="mx-auto max-w-md pt-20">
      <h1 className="text-[26px] font-semibold tracking-tight">Connect an assistant</h1>
      <Suspense fallback={<div className="mt-6 h-64" />}>
        <Consent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/**
 * The OAuth provider (lib/auth.ts) sends the person here with a signed copy of the authorization
 * request. Everything the client says about itself (name, links) is its own claim, so the page shows
 * where the answer goes (the redirect host) and the client id's host, and never the client's logo.
 * Drafting (`posts:write`) is offered to the owner only; everyone else's grant leaves it out (enforced
 * again in answerConsentAction). A banned account cannot connect anything.
 */
async function Consent({ searchParams }: { searchParams: PageProps<"/oauth/consent">["searchParams"] }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  if (await isBanned(viewer.email)) return <p className="mt-4 text-muted">This account can&apos;t connect assistants to bigtuna.dev.</p>;
  const all = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const v of Array.isArray(value) ? value : [value]) if (v !== undefined) all.append(key, v);
  }
  // Only the signed parameters: anything else in the URL is not part of the request.
  const signed = new Set(["sig", "ba_param", ...all.getAll("ba_param")]);
  const query = new URLSearchParams([...all].filter(([key]) => signed.has(key)));
  const { secret } = await auth.$context;
  const clientId = query.get("client_id");
  if (!clientId || !(await verifyOAuthQueryParams(query.toString(), secret))) {
    return <p className="mt-4 text-muted">This request has expired or is not valid. Start connecting again from your assistant.</p>;
  }
  const client = await auth.api.getOAuthClientPublic({ query: { client_id: clientId }, headers: await headers() }).catch(() => null);
  if (!client) return <p className="mt-4 text-muted">That assistant is not registered here. Start connecting again from your assistant.</p>;

  const requested = (query.get("scope") ?? "").split(" ").filter(Boolean);
  const granted = requested.filter((s) => s !== WRITE_SCOPE || viewer.isOwner);
  const redirectUri = query.get("redirect_uri") ?? "";
  const name = client.client_name?.trim();

  return (
    <div className="mt-4 grid gap-5">
      <p className="text-muted">
        {name ? (
          <>
            An app that calls itself <strong className="text-fg">{name}</strong> wants to use bigtuna.dev as <strong className="text-fg">{viewer.email}</strong>.
          </>
        ) : (
          <>
            An app wants to use bigtuna.dev as <strong className="text-fg">{viewer.email}</strong>.
          </>
        )}{" "}
        It will read what you can read here: public posts, plus the private ones you are invited to.
      </p>
      <dl className="grid gap-1 text-sm">
        <div className="flex gap-2">
          <dt className="text-muted">Sends you back to</dt>
          <dd className="font-medium break-all">{hostOf(redirectUri)}</dd>
        </div>
        {clientId.startsWith("https://") && (
          <div className="flex gap-2">
            <dt className="text-muted">Identifies as</dt>
            <dd className="font-medium break-all">{hostOf(clientId)}</dd>
          </div>
        )}
      </dl>
      {granted.length > 0 && (
        <div>
          <p className="text-sm text-muted">It will also be able to:</p>
          <ul className="mt-2 grid list-disc gap-1 pl-5 text-sm">
            {granted.map((s) => (
              <li key={s} className={s === WRITE_SCOPE ? "font-medium text-accent" : undefined}>
                {SCOPE_LABELS[s] ?? s}
              </li>
            ))}
          </ul>
        </div>
      )}
      {requested.includes(WRITE_SCOPE) && !viewer.isOwner && <p className="text-sm text-muted">It asked to edit drafts too; only the site owner can allow that, so it won&apos;t get it.</p>}
      <p className="text-sm text-muted">Only continue if you started this from your assistant just now.</p>
      <ConsentButtons scope={granted.join(" ")} oauthQuery={query.toString()} />
    </div>
  );
}
