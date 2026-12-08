import { NextResponse } from "next/server";
import { withErrorHandling } from "@/lib/api/with-error-handling";
import { createOwnerToken, isAdminSecret, isOwnerRequest, OWNER_COOKIE, OWNER_SESSION_MAX_AGE_S } from "@/lib/auth/owner-session";

// The owner's sign-in: GET { owner }, POST { secret } signs this browser in
// for 90 days (httpOnly cookie), DELETE signs it out. The secret is the
// same ADMIN_SECRET /admin uses.
export const dynamic = "force-dynamic";

export const GET = withErrorHandling(async (request: Request) => {
  return NextResponse.json({ owner: isOwnerRequest(request) }, { headers: { "Cache-Control": "no-store" } });
});

export const POST = withErrorHandling(async (request: Request) => {
  const body = await request.json().catch(() => null);
  const secret = typeof body?.secret === "string" ? body.secret : null;
  if (!isAdminSecret(secret)) {
    // A short pause on a wrong secret slows guessing.
    await new Promise((r) => setTimeout(r, 750));
    return NextResponse.json({ error: "Incorrect owner secret" }, { status: 401 });
  }
  const token = createOwnerToken();
  if (!token) return NextResponse.json({ error: "ADMIN_SECRET is not configured on the server" }, { status: 500 });
  const res = NextResponse.json({ owner: true });
  res.cookies.set(OWNER_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: OWNER_SESSION_MAX_AGE_S,
  });
  return res;
});

export const DELETE = withErrorHandling(async () => {
  const res = NextResponse.json({ owner: false });
  res.cookies.set(OWNER_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
  return res;
});
