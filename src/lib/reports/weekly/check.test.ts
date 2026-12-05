import { describe, expect, it } from "vitest";
import { checkedProblem, contentHash, figuresKey } from "./check";
import type { WeeklyCommentary, WeeklyReportData } from "./types";

const data = { version: 1, asOf: "2026-12-04", generatedAt: "a", sourceComputedAt: "b", amcs: [] } as unknown as WeeklyReportData;
const commentary = { takeaways: [], sections: {} } as unknown as WeeklyCommentary;

describe("publish gate", () => {
  it("ignores run timestamps when comparing figures", () => {
    expect(figuresKey({ ...data, generatedAt: "x", sourceComputedAt: "y" })).toBe(figuresKey(data));
  });

  it("refuses missing, unchecked or stale commentary", () => {
    expect(checkedProblem(data, null)).toBe("no commentary");
    expect(checkedProblem(data, commentary)).toMatch(/not passed/);
    const stale = { ...commentary, check: { verdict: "pass", checkedAt: "", hash: "nope" } } as WeeklyCommentary;
    expect(checkedProblem(data, stale)).toMatch(/changed after the check/);
  });

  it("accepts a pass stamp that matches the figures and text", () => {
    const stamped = { ...commentary, check: { verdict: "pass", checkedAt: "", hash: contentHash(data, commentary) } } as WeeklyCommentary;
    expect(checkedProblem(data, stamped)).toBeNull();
  });
});
