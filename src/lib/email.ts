import "server-only";
import { hit } from "@/lib/rate-limit";

export type Email = { to: string; subject: string; text: string; html: string };

/**
 * The site-wide ceiling on sent email, whoever asks. The per-address and per-IP caps (sign-in-links.ts)
 * stop one person; this stops everyone together, so the bill has a hard maximum even if those are
 * dodged with many addresses and IPs. Override with EMAIL_LIMIT_HOUR / _DAY / _MONTH (the month is a
 * rolling 30 days from its first email). The defaults sit under Resend's free plan.
 */
function globalLimits() {
  const n = (name: string, fallback: number) => {
    const v = Number(process.env[name]);
    return Number.isFinite(v) && v >= 0 && process.env[name] !== undefined && process.env[name] !== "" ? v : fallback;
  };
  return [
    { window: "hour", seconds: 3_600, limit: n("EMAIL_LIMIT_HOUR", 30) },
    { window: "day", seconds: 86_400, limit: n("EMAIL_LIMIT_DAY", 90) },
    { window: "month", seconds: 30 * 86_400, limit: n("EMAIL_LIMIT_MONTH", 2_500) },
  ] as const;
}

/**
 * Sends through Resend and returns whether it was sent. Without RESEND_API_KEY/EMAIL_FROM it logs the
 * message instead (local dev only); in production a missing configuration is an error so links are never
 * silently dropped.
 *
 * Everything counts against the global caps above. Mail the owner triggers on purpose (`ownerInitiated`:
 * invites, the assistant-connected notice) is counted but never refused; everything a visitor can cause
 * (sign-in links, verification, password reset) is refused once a cap is hit, silently to the visitor and
 * with a log line for me. The cost of that: a flood from many addresses can use the budget up and delay
 * real sign-in emails until the window rolls over; it can never raise the bill.
 */
export async function sendEmail(email: Email, opts: { ownerInitiated?: boolean } = {}): Promise<boolean> {
  let allowed = true;
  for (const w of globalLimits()) {
    if (!(await hit(`email:global:${w.window}`, w.limit, w.seconds))) allowed = false;
  }
  if (!allowed && !opts.ownerInitiated) {
    console.warn("[email] global send cap reached; not sending (raise EMAIL_LIMIT_HOUR/_DAY/_MONTH if this is real traffic)");
    return false;
  }
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) {
    if (process.env.NODE_ENV === "production") throw new Error("RESEND_API_KEY and EMAIL_FROM must be set");
    console.log(`[email, not sent: Resend is not configured]\nTo: ${email.to}\nSubject: ${email.subject}\n\n${email.text}\n`);
    return true;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: email.to, subject: email.subject, text: email.text, html: email.html }),
  });
  if (!res.ok) throw new Error(`Resend responded ${res.status}: ${await res.text()}`);
  return true;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function layout(heading: string, body: string, action: { label: string; url: string }, footer: string) {
  return `<!doctype html><html><body style="margin:0;background:#faf8f4;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1d1b18">
<div style="max-width:480px;margin:0 auto;padding:40px 24px">
<p style="font-weight:600;font-size:15px;margin:0 0 28px">bigtuna.dev</p>
<h1 style="font-size:22px;line-height:1.3;margin:0 0 12px">${escapeHtml(heading)}</h1>
<p style="font-size:16px;line-height:1.6;margin:0 0 24px">${escapeHtml(body)}</p>
<p style="margin:0 0 28px"><a href="${escapeHtml(action.url)}" style="display:inline-block;background:#1d1b18;color:#faf8f4;text-decoration:none;font-weight:500;padding:11px 18px;border-radius:8px">${escapeHtml(action.label)}</a></p>
<p style="font-size:13px;line-height:1.5;color:#71695f;margin:0">${escapeHtml(footer)}</p>
</div></body></html>`;
}

export function magicLinkEmail(to: string, url: string): Email {
  const body = "Use this link to sign in. It works once and expires in 15 minutes.";
  const footer = "If you didn't ask for this, you can ignore this email.";
  return {
    to,
    subject: "Your sign-in link for bigtuna.dev",
    text: `${body}\n\n${url}\n\n${footer}`,
    html: layout("Sign in to bigtuna.dev", body, { label: "Sign in", url }, footer),
  };
}

export function verifyEmail(to: string, url: string): Email {
  const body = "Confirm this email address to finish creating your account. The link works for an hour.";
  const footer = "If you didn't create an account, you can ignore this email.";
  return {
    to,
    subject: "Confirm your email for bigtuna.dev",
    text: `${body}\n\n${url}\n\n${footer}`,
    html: layout("Confirm your email", body, { label: "Confirm email", url }, footer),
  };
}

export function resetPasswordEmail(to: string, url: string): Email {
  const body = "Use this link to choose a new password. It works for an hour.";
  const footer = "If you didn't ask for this, you can ignore this email. Your password stays the same.";
  return {
    to,
    subject: "Reset your bigtuna.dev password",
    text: `${body}\n\n${url}\n\n${footer}`,
    html: layout("Choose a new password", body, { label: "Reset password", url }, footer),
  };
}

export function inviteEmail(to: string, post: { title: string; url: string }): Email {
  const body = `I shared a private post with you: "${post.title}". You'll be asked to sign in with this email address, no password needed.`;
  const footer = "You received this because I added your email address to the post's reader list.";
  return {
    to,
    subject: `A post for you: ${post.title}`,
    text: `${body}\n\n${post.url}\n\n${footer}`,
    html: layout("A post for you", body, { label: "Read the post", url: post.url }, footer),
  };
}

/** To the owner whenever an assistant is connected to their account, so a connection they didn't make stands out. */
export function assistantConnectedEmail(to: string, app: { name: string | null; returnHost: string; canDraft: boolean; manageUrl: string }): Email {
  const who = app.name ? `An app calling itself "${app.name}"` : "An app";
  const can = app.canDraft ? "read every post, including private ones, and create and edit your drafts" : "read every post, including private ones";
  const body = `${who} (sending sign-ins back to ${app.returnHost}) was just connected to your bigtuna.dev account. It can ${can}. If that wasn't you, disconnect it now.`;
  const footer = "You get this email whenever an assistant is connected to the owner account.";
  return {
    to,
    subject: "An assistant was connected to your bigtuna.dev account",
    text: `${body}\n\n${app.manageUrl}\n\n${footer}`,
    html: layout("An assistant was connected", body, { label: "Review connected assistants", url: app.manageUrl }, footer),
  };
}
