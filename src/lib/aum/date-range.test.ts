import { describe, expect, it } from "vitest";
import {
  cappedRangeCutoff,
  computeRangeCutoffDate,
  filterByRange,
  fromRange,
  fromRangeDate,
  isFromRange,
  isIsoDate,
  isRangeOption,
  rangeLabel,
  rangeMonths,
  yearsBetween,
} from "./date-range";

const days = (dates: string[]) => dates.map((date) => ({ date }));

describe("From date periods", () => {
  it("round-trips a start date", () => {
    expect(fromRange("2023-01-02")).toBe("from:2023-01-02");
    expect(fromRangeDate("from:2023-01-02")).toBe("2023-01-02");
    expect(isFromRange("from:2023-01-02")).toBe(true);
    expect(isFromRange("3y")).toBe(false);
    expect(fromRangeDate("all")).toBeNull();
  });
  it("accepts presets and real dates only (saved settings, API bodies)", () => {
    for (const v of ["6m", "1y", "2y", "3y", "4y", "all", "from:2023-01-02", "from:2024-02-29"]) expect(isRangeOption(v)).toBe(true);
    for (const v of ["3m", "5y", "from:2023-02-30", "from:2023-1-2", "from:", "2023-01-02", 3, null, undefined]) expect(isRangeOption(v)).toBe(false);
    expect(isIsoDate("2023-02-29")).toBe(false);
  });
  it("labels and lengths", () => {
    expect(rangeLabel("from:2023-01-02")).toBe("From 2 Jan 2023");
    expect(rangeLabel("3y")).toBe("3Y");
    expect(rangeMonths("from:2023-01-02")).toBeNull();
    expect(rangeMonths("4y")).toBe(48);
    expect(yearsBetween("2023-01-02", "2026-11-30").toFixed(1)).toBe("3.9");
  });
  it("cuts at the date, whatever the series' own last day", () => {
    const s = days(["2022-12-30", "2023-01-02", "2023-01-03", "2026-11-30"]);
    expect(computeRangeCutoffDate(s, "from:2023-01-02")).toBe("2023-01-02");
    expect(filterByRange(s, "from:2023-01-02").map((p) => p.date)).toEqual(["2023-01-02", "2023-01-03", "2026-11-30"]);
    // A non-trading start keeps the next session on.
    expect(filterByRange(s, "from:2023-01-01").map((p) => p.date)).toEqual(["2023-01-02", "2023-01-03", "2026-11-30"]);
    expect(computeRangeCutoffDate([], "from:2023-01-02")).toBeNull();
  });
  it("a series that starts later (listed after the date) keeps all its days", () => {
    const icici = days(["2025-12-19", "2026-06-01", "2026-11-30"]);
    expect(filterByRange(icici, "from:2023-01-02")).toEqual(icici);
  });
  it("PE / Mcap-Sales start where Ratio / Regression do when the date is earlier (AMC Analytics)", () => {
    const pe = days(["2018-08-06", "2023-01-02", "2026-11-30"]);
    expect(cappedRangeCutoff(pe, "from:2020-01-01", "2023-01-02")).toEqual({ cutoff: "2023-01-02", capped: true });
    expect(cappedRangeCutoff(pe, "from:2024-06-01", "2023-01-02")).toEqual({ cutoff: "2024-06-01", capped: false });
    // No Ratio / Regression window (Stock Correlation): the date itself.
    expect(cappedRangeCutoff(pe, "from:2020-01-01", null)).toEqual({ cutoff: "2020-01-01", capped: false });
  });
});
