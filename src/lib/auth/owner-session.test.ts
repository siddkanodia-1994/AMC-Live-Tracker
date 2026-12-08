import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createOwnerToken, isAdminSecret, isOwnerRequest, OWNER_COOKIE, OWNER_SESSION_MAX_AGE_S, readCookie, verifyOwnerToken } from "./owner-session";
import { requireAdminSecret, UnauthorizedError } from "./admin-guard";

const SECRET = "test-admin-secret-123";

function req(headers: Record<string, string> = {}) {
  return new Request("https://example.test/api/x", { method: "POST", headers });
}

describe("owner session", () => {
  const before = process.env.ADMIN_SECRET;
  beforeEach(() => {
    process.env.ADMIN_SECRET = SECRET;
  });
  afterEach(() => {
    process.env.ADMIN_SECRET = before;
  });

  it("checks the admin secret exactly", () => {
    expect(isAdminSecret(SECRET)).toBe(true);
    expect(isAdminSecret(`${SECRET}x`)).toBe(false);
    expect(isAdminSecret("")).toBe(false);
    expect(isAdminSecret(null)).toBe(false);
  });

  it("issues a token that verifies until it expires", () => {
    const now = 1_700_000_000_000;
    const token = createOwnerToken(now)!;
    expect(verifyOwnerToken(token, now + 1000)).toBe(true);
    expect(verifyOwnerToken(token, now + OWNER_SESSION_MAX_AGE_S * 1000 + 1)).toBe(false);
  });

  it("rejects tampered tokens and tokens signed with another secret", () => {
    const now = Date.now();
    const token = createOwnerToken(now)!;
    const [exp, sig] = token.split(".");
    expect(verifyOwnerToken(`${Number(exp) + 1}.${sig}`, now)).toBe(false);
    const flipped = sig.slice(0, -1) + (sig.endsWith("A") ? "B" : "A");
    expect(verifyOwnerToken(`${exp}.${flipped}`, now)).toBe(false);
    expect(verifyOwnerToken("garbage", now)).toBe(false);
    process.env.ADMIN_SECRET = "rotated";
    expect(verifyOwnerToken(token, now)).toBe(false);
  });

  it("never verifies when no secret is configured", () => {
    const token = createOwnerToken()!;
    delete process.env.ADMIN_SECRET;
    expect(createOwnerToken()).toBeNull();
    expect(verifyOwnerToken(token)).toBe(false);
    expect(isAdminSecret("")).toBe(false);
  });

  it("reads one cookie from the header", () => {
    expect(readCookie(req({ cookie: `a=1; ${OWNER_COOKIE}=x.y; b=2` }), OWNER_COOKIE)).toBe("x.y");
    expect(readCookie(req({ cookie: "a=1" }), OWNER_COOKIE)).toBeNull();
    expect(readCookie(req(), OWNER_COOKIE)).toBeNull();
  });

  it("treats a request as the owner's only with a valid cookie or the admin secret", () => {
    const token = createOwnerToken()!;
    expect(isOwnerRequest(req())).toBe(false);
    expect(isOwnerRequest(req({ cookie: `${OWNER_COOKIE}=${token}` }))).toBe(true);
    expect(isOwnerRequest(req({ cookie: `${OWNER_COOKIE}=1.bad` }))).toBe(false);
    expect(isOwnerRequest(req({ "x-admin-secret": SECRET }))).toBe(true);
    expect(isOwnerRequest(req({ "x-admin-secret": "nope" }))).toBe(false);
  });

  it("lets /admin routes accept the owner cookie as well as the header", () => {
    const token = createOwnerToken()!;
    expect(() => requireAdminSecret(req({ "x-admin-secret": SECRET }))).not.toThrow();
    expect(() => requireAdminSecret(req({ cookie: `${OWNER_COOKIE}=${token}` }))).not.toThrow();
    expect(() => requireAdminSecret(req())).toThrow(UnauthorizedError);
  });
});
