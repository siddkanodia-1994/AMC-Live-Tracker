import { isAdminSecret, OWNER_COOKIE, readCookie, verifyOwnerToken } from "./owner-session";

export class UnauthorizedError extends Error {
  constructor(message = "Unauthorized") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

/** The admin secret in x-admin-secret, or the owner's signed-in session cookie (same secret behind both). */
export function requireAdminSecret(request: Request): void {
  if (!process.env.ADMIN_SECRET) {
    throw new Error("ADMIN_SECRET is not configured on the server");
  }
  if (isAdminSecret(request.headers.get("x-admin-secret"))) return;
  if (verifyOwnerToken(readCookie(request, OWNER_COOKIE))) return;
  throw new UnauthorizedError();
}
