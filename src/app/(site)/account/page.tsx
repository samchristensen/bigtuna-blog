import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ConnectionList } from "@/components/connection-list";
import { SignOutButton } from "@/components/sign-out-button";
import { getAccountOverview, isFreshSignIn, type MyComment, type SignInMethod } from "@/lib/account";
import { listConnections, toConnectionRow } from "@/lib/connections";
import { getViewer, signedInAt } from "@/lib/session";
import { DeleteAccount } from "./delete-account";
import { NameForm } from "./name-form";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

const button = "cursor-pointer rounded-lg border border-border bg-bg px-3 py-1.5 text-sm font-medium hover:border-fg disabled:opacity-60";
const section = "mt-10 border-t border-border pt-6";
const link = "underline decoration-border underline-offset-4 hover:decoration-accent";

const METHOD_LABELS: Record<SignInMethod, string> = { google: "Google", github: "GitHub", credential: "a password" };
const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Anyone signed in: the name on their comments, how they sign in, their comments, assistants, and deleting the account. */
export default function AccountPage() {
  return (
    <div className="max-w-xl">
      <h1 className="pt-12 text-[40px] font-extrabold leading-tight tracking-[-0.04em]">Your account</h1>
      <Suspense fallback={<div className="mt-6 h-96" aria-busy="true" />}>
        <Account />
      </Suspense>
    </div>
  );
}

async function Account() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  const [overview, connections, since] = await Promise.all([getAccountOverview(viewer), listConnections(viewer.id), signedInAt()]);
  const methods = overview.methods.map((m) => METHOD_LABELS[m]);
  return (
    <>
      <p className="mt-2 text-muted [overflow-wrap:anywhere]">
        Signed in as <span className="text-fg">{viewer.email}</span>
        {methods.length > 0 ? ` with ${methods.join(" or ")}.` : " with an emailed link."}
      </p>

      <section className={section} aria-labelledby="name-heading">
        <h2 id="name-heading" className="font-semibold">
          Your name
        </h2>
        <p className="mt-1 mb-3 text-sm text-muted">Shown next to your comments. Nothing else about you is public.</p>
        <NameForm name={overview.name} />
      </section>

      <section className={section} aria-labelledby="comments-heading">
        <h2 id="comments-heading" className="font-semibold">
          Your comments {overview.comments.length > 0 && <span className="text-sm font-normal text-muted">· {overview.comments.length}</span>}
        </h2>
        <CommentList comments={overview.comments} />
        {overview.unlistedComments > 0 && (
          <p className="mt-3 text-sm text-muted">
            {overview.unlistedComments === 1 ? "One more is" : `${overview.unlistedComments} more are`} on posts you can no longer open.
          </p>
        )}
      </section>

      {connections.length > 0 && (
        <section className={section} aria-labelledby="assistants-heading">
          <h2 id="assistants-heading" className="font-semibold">
            Connected assistants
          </h2>
          <p className="mt-1 mb-4 text-sm text-muted">
            AI assistants you connected read the site as you. Disconnecting one cuts it off at once.
          </p>
          <ConnectionList connections={connections.map(toConnectionRow)} buttonClass={button} />
        </section>
      )}

      <section className={section}>
        <SignOutButton className={button} />
      </section>

      <section className={section} aria-labelledby="delete-heading">
        <h2 id="delete-heading" className="font-semibold">
          Delete your account
        </h2>
        {viewer.isOwner ? (
          <p className="mt-1 text-sm text-muted">
            This is the owner&apos;s account, which can&apos;t be deleted. Its settings are in the{" "}
            <Link href="/admin/account" className={link}>
              admin
            </Link>
            .
          </p>
        ) : (
          <DeleteAccount
            email={viewer.email}
            fresh={isFreshSignIn(since)}
            providers={overview.methods.filter((m) => m !== "credential")}
            hasPassword={overview.methods.includes("credential")}
            commentCount={overview.comments.length + overview.unlistedComments}
          />
        )}
      </section>
    </>
  );
}

function CommentList({ comments }: { comments: MyComment[] }) {
  if (comments.length === 0) return <p className="mt-1 text-sm text-muted">You haven&apos;t commented yet.</p>;
  return (
    <ol className="mt-2">
      {comments.map((c) => (
        <li key={c.id} className="border-t border-border py-3 first:border-t-0">
          <Link href={`/writing/${c.postSlug}#comment-${c.id}`} className="group block no-underline">
            <span className="text-sm text-muted">
              On <span className="text-fg group-hover:text-accent">{c.postTitle}</span> · {day.format(c.createdAt)}
            </span>
            <span className="mt-0.5 line-clamp-2 block whitespace-pre-wrap break-words text-[15px]">{c.body}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
