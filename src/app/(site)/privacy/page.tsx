import type { Metadata } from "next";
import Link from "next/link";
import { email } from "@/content/site";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What bigtuna.dev keeps when you sign in with Google or GitHub, and why.",
};

const link = "underline decoration-border underline-offset-4 hover:decoration-accent";

/** Plain-language privacy policy; linked from the footer and the Google/GitHub OAuth app settings. Keep it true to auth.ts, comments.ts and views.ts. */
export default function Privacy() {
  return (
    <>
      <h1 className="pt-12 text-[40px] font-extrabold leading-tight tracking-[-0.04em]">Privacy</h1>
      <div className="mt-6 space-y-5 text-[17px] leading-relaxed [&_h2]:pt-3 [&_h2]:text-xl [&_h2]:font-semibold [&_li]:mt-1.5 [&_ul]:list-disc [&_ul]:pl-5">
        <p>
          This is a personal blog. Signing in exists for one reason: to know who wrote a comment, so I can keep the
          conversation civil and block people who aren&apos;t. I don&apos;t sell, share or advertise with anything you
          give me, and there are no third-party trackers on the site.
        </p>

        <h2>Signing in with Google or GitHub</h2>
        <p>When you sign in, I ask the provider for your basic profile only. The site keeps:</p>
        <ul>
          <li>your email address, which identifies your account,</li>
          <li>your name, shown next to your comments (you can change it on your account page),</li>
          <li>your profile picture&apos;s address, as the provider sends it.</li>
        </ul>
        <p>
          The provider also hands back a sign-in token. It is stored encrypted and never used: the site does not read
          your contacts, repositories, files or anything else in your Google or GitHub account.
        </p>

        <h2>What else is kept</h2>
        <ul>
          <li>The comments you post, until you or I delete them.</li>
          <li>Your sign-in session (with the IP address and browser it started from), so you stay signed in.</li>
          <li>
            Which posts you open while signed in, so I can see who reads what. Visitors who aren&apos;t signed in are
            counted anonymously, with a hash that changes every day; there are no cookies for this.
          </li>
          <li>
            When an AI assistant reads the site through its MCP server: which assistant it said it was (for example
            Claude Code or ChatGPT), which tool it used, and when, counted with the same daily hash. If you signed it
            in, the request is tied to your account. Your conversation with the assistant never reaches this site, and the
            search words it sends are used for the search and not kept.
          </li>
          <li>Short-lived counters per IP address, to rate-limit spam.</li>
          <li>
            If I&apos;m the one reading, a cookie on my own browser and a scrambled form of my own IP address (kept for
            30 days), so my visits can be left out of the numbers. Nobody else gets that cookie.
          </li>
        </ul>

        <h2>Who sees it</h2>
        <p>
          Only me. Other readers see your name next to your comments and nothing else. The site runs on Railway, and
          sign-in emails, if you ask for one, go through Resend; neither gets your data for its own use.
        </p>

        <h2>Deleting your data</h2>
        <p>
          You can delete any of your comments at any time. To delete your whole account, open{" "}
          <Link href="/account" className={link}>
            Your account
          </Link>{" "}
          (signed in, from the menu under your address) and choose Delete account. It removes your account, your name,
          your comments, your sign-ins and any connected assistants straight away. Posts you read, and your assistants&apos;
          requests, stay in the site&apos;s counts without your name. Copies may remain in database backups until those are replaced.
        </p>
        <p>
          Two things are kept, because they are my lists, not your account: if I banned your address, the ban stays, and
          if I invited your address to a private post or added it to the list of people who may get an emailed sign-in
          link, it stays there in case you come back.
        </p>
        <p>
          Can&apos;t sign in? Email{" "}
          <a href={`mailto:${email}`} className={link}>
            {email}
          </a>{" "}
          and I&apos;ll delete it for you. You can also revoke the site&apos;s access from your Google or GitHub account
          settings.
        </p>
      </div>
    </>
  );
}
