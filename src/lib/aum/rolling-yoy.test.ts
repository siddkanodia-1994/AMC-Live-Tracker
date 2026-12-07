import { describe, expect, it } from "vitest";
import {
  addDays,
  clampAvgDays,
  dailyCorrelation,
  growthOverPe,
  rollingAverage,
  rollingYoy,
  yearEarlier,
} from "./rolling-yoy";

// Every calendar day from `from` for `n` days, value = f(i).
function series(from: string, n: number, f: (i: number) => number) {
  return Array.from({ length: n }, (_, i) => ({ date: addDays(from, i), value: f(i) }));
}

describe("dates", () => {
  it("moves days and years", () => {
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
    expect(yearEarlier("2024-02-29")).toBe("2023-02-28");
    expect(yearEarlier("2024-12-07")).toBe("2023-12-07");
  });
  it("clamps Avg days", () => {
    expect(clampAvgDays(0)).toBe(1);
    expect(clampAvgDays(30.4)).toBe(30);
    expect(clampAvgDays(9999)).toBe(365);
    expect(clampAvgDays(Number.NaN)).toBe(30);
  });
});

describe("rollingAverage", () => {
  it("averages the last N sessions and waits for a full window", () => {
    const out = rollingAverage(series("2024-01-01", 10, (i) => i), 3);
    expect(out[0]).toEqual({ date: "2024-01-03", value: 1 });
    expect(out.at(-1)).toEqual({ date: "2024-01-10", value: 8 });
    expect(out).toHaveLength(8);
  });
  it("counts sessions, not calendar days (holiday gaps don't shrink the window)", () => {
    const rows = [
      { date: "2024-01-01", value: 10 },
      { date: "2024-01-02", value: 20 },
      { date: "2024-01-05", value: 40 },
    ];
    expect(rollingAverage(rows, 3).at(-1)).toEqual({ date: "2024-01-05", value: 70 / 3 });
  });
});

describe("rollingYoy", () => {
  it("compares the N-session average with the N sessions ending a year earlier", () => {
    // Flat 100 in 2023, flat 120 in 2024: +20%.
    const rows = [...series("2023-01-02", 365, () => 100), ...series("2024-01-02", 120, () => 120)];
    const out = rollingYoy(rows, 30);
    // 30 sessions must sit on or before the year-earlier date: 2023-01-31 is the 30th.
    expect(out[0].date).toBe("2024-01-31");
    expect(out[0].value).toBeCloseTo(0.2, 10);
  });
  it("uses the last session on or before the year-earlier date (weekend)", () => {
    // Year-earlier date 2023-01-08 is missing: the window ends on 2023-01-06.
    const prev = [
      { date: "2023-01-05", value: 100 },
      { date: "2023-01-06", value: 200 },
    ];
    const now = [
      { date: "2024-01-05", value: 300 },
      { date: "2024-01-08", value: 300 },
    ];
    const out = rollingYoy([...prev, ...now], 2);
    expect(out.at(-1)).toEqual({ date: "2024-01-08", value: 300 / 150 - 1 });
  });
  it("uses averages, not single days", () => {
    const rows = [...series("2023-01-01", 366, () => 100), ...series("2024-01-02", 60, (i) => (i % 2 ? 130 : 90))];
    const out = rollingYoy(rows, 2);
    for (const p of out.filter((x) => x.date >= "2024-01-03")) expect(p.value).toBeCloseTo(0.1, 10);
  });
});

describe("dailyCorrelation", () => {
  it("pairs dates both series have", () => {
    const a = series("2024-01-01", 100, (i) => i);
    const b = series("2024-01-01", 100, (i) => 2 * i + 1);
    const c = dailyCorrelation(a, b)!;
    expect(c.r).toBeCloseTo(1, 10);
    expect(c.n).toBe(100);
  });
  it("needs enough overlap", () => {
    expect(dailyCorrelation(series("2024-01-01", 10, (i) => i), series("2024-01-01", 10, (i) => i))).toBeNull();
  });
});

describe("growthOverPe", () => {
  it("divides growth in % points by PE and skips gaps", () => {
    const pe = [
      { date: "2024-01-01", value: 40 },
      { date: "2024-01-02", value: 0 },
      { date: "2024-01-03", value: 50 },
    ];
    const g = new Map([
      ["2024-01-01", 0.2],
      ["2024-01-02", 0.1],
    ]);
    expect(growthOverPe(pe, (d) => g.get(d))).toEqual([{ date: "2024-01-01", value: 0.5 }]);
  });
});
