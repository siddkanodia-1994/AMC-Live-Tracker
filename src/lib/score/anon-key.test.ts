import { describe, expect, it } from "vitest";
import { checkAnonKey } from "./anon-key";

const jwt = (payload: object) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;

describe("checkAnonKey", () => {
  it("accepts a JWT whose role is anon", () => {
    expect(checkAnonKey(jwt({ role: "anon", ref: "hxdtzvoexkandgaptfba" }))).toEqual({ ok: true });
  });
  it("refuses a service_role JWT", () => {
    const r = checkAnonKey(jwt({ role: "service_role" }));
    expect(r.ok).toBe(false);
  });
  it("refuses an authenticated-role JWT", () => {
    expect(checkAnonKey(jwt({ role: "authenticated" })).ok).toBe(false);
  });
  it("accepts a publishable key and refuses a secret key", () => {
    expect(checkAnonKey("sb_publishable_abc123").ok).toBe(true);
    expect(checkAnonKey("sb_secret_abc123").ok).toBe(false);
  });
  it("refuses missing or malformed keys", () => {
    expect(checkAnonKey(undefined).ok).toBe(false);
    expect(checkAnonKey("").ok).toBe(false);
    expect(checkAnonKey("not-a-key").ok).toBe(false);
    expect(checkAnonKey("a.b.c").ok).toBe(false);
  });
});
