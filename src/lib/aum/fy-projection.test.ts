import { describe, expect, it } from "vitest";
import { fyNumber, projectFyAverage, tradingDaysAfter } from "./fy-projection";

describe("tradingDaysAfter", () => {
  it("skips weekends and NSE holidays, excluding the start day", () => {
    // Thu 24 Dec 2026 → Mon 28 Dec: Fri 25 is Christmas, Sat/Sun off → only Mon 28.
    expect(tradingDaysAfter("2026-12-24", "2026-12-28")).toBe(1);
    expect(tradingDaysAfter("2026-12-28", "2026-12-28")).toBe(0);
  });
});

describe("fyNumber", () => {
  it("reads the year", () => {
    expect(fyNumber("FY 2027")).toBe(2027);
    expect(fyNumber("Q1 FY 2027")).toBeNull();
  });
});

describe("projectFyAverage", () => {
  it("weights the observed average and the exit AUM by days", () => {
    const remaining = tradingDaysAfter("2026-12-08", "2027-03-31");
    const p = projectFyAverage({ value: 100, days: 170 }, 200, "2026-12-08", 2027);
    expect(p?.remainingDays).toBe(remaining);
    expect(p?.value).toBeCloseTo((100 * 170 + 200 * remaining) / (170 + remaining), 9);
  });

  it("equals the observed average once the year is over", () => {
    expect(projectFyAverage({ value: 100, days: 240 }, 200, "2027-03-31", 2027)?.value).toBe(100);
  });

  it("is null without data", () => {
    expect(projectFyAverage({ value: null, days: 0 }, 200, "2026-12-08", 2027)).toBeNull();
    expect(projectFyAverage({ value: 100, days: 10 }, null, "2026-12-08", 2027)).toBeNull();
  });
});
