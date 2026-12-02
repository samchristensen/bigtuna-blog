import { email } from "@/content/site";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "About" };

export default function About() {
  return (
    <>
      <h1 className="pt-12 text-4xl font-semibold leading-tight tracking-tight">About</h1>
      <div className="mt-6 text-[17px]">
        <p className="mb-4">
          I&apos;m Sam. I write software for a living and for fun, which is either a healthy balance or the opposite.
        </p>
        <p className="mb-4">
          This site is a place to think out loud: how I build things, what I&apos;m learning, and the stuff outside of work
          that I care about, like sports and whatever I&apos;m obsessed with this month.
        </p>
        <p className="mb-4">
          Want to say hi? Email me at{" "}
          <a href={`mailto:${email}`} className="underline decoration-border underline-offset-4 hover:decoration-accent">
            {email}
          </a>
          .
        </p>
      </div>
    </>
  );
}
