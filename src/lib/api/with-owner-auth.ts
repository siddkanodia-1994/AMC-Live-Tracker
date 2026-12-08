import { NextResponse } from "next/server";
import { isOwnerRequest } from "../auth/owner-session";

export const OWNER_ONLY_ERROR = "Only the owner can change shared values. Sign in as owner, or your edit stays in this browser.";

/**
 * Wraps a shared-value write so only the owner (session cookie or admin
 * secret) can make it: anyone else gets 403 JSON. Visitors' edits never
 * reach these routes; the client keeps them in the browser instead.
 */
export function withOwnerAuth<Args extends unknown[]>(handler: (request: Request, ...args: Args) => Promise<Response>) {
  return async (request: Request, ...args: Args): Promise<Response> => {
    if (!isOwnerRequest(request)) {
      return NextResponse.json({ error: OWNER_ONLY_ERROR, ownerOnly: true }, { status: 403 });
    }
    return handler(request, ...args);
  };
}
