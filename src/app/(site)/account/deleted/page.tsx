import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Account deleted", robots: { index: false } };

const link = "underline decoration-border underline-offset-4 hover:decoration-accent";

/** Where deleting an account lands (account/delete-account.tsx). Static: it knows nothing about who left. */
export default function AccountDeleted() {
  return (
    <div className="mx-auto max-w-md pt-20 text-center">
      <h1 className="text-[26px] font-semibold tracking-tight">Your account is deleted</h1>
      <p className="mt-3 text-muted">
        Your comments and sign-ins are gone, and you&apos;re signed out. Thanks for reading; you&apos;re welcome back any time.
      </p>
      <p className="mt-6">
        <Link href="/" className={link}>
          Back to the home page
        </Link>
      </p>
    </div>
  );
}
