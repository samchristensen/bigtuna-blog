import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

const EDITOR_PATH = /^\/admin\/posts\/([0-9a-f-]{36})\/?$/i;

// Optimistic gate only: sends visitors without a session cookie to /login. Real authorization happens
// in every admin page and action (requireOwner / assertOwner).
// Exception: an editor link (/admin/posts/<id>) is often shared by mistake, so without a session it goes
// to /api/open-post/<id>, which sends the visitor to the public post if they may read it, else to /login.
export function proxy(request: NextRequest) {
  if (getSessionCookie(request)) return NextResponse.next();
  const editor = EDITOR_PATH.exec(request.nextUrl.pathname);
  if (editor) return NextResponse.redirect(new URL(`/api/open-post/${editor[1]}`, request.url));
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = { matcher: ["/admin/:path*"] };
