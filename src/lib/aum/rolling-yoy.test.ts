import { describe, expect, it } from "vitest";
import {
  addDays,
  clampAvgDays,
  dailyCorrelation,
  firstRollingYoyDate,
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
  it("averages the last N calendar days and waits for a full window", () => {
    const out = rollingAverage(series("2024-01-01", 10, (i) => i), 3);
    expect(out[0]).toEqual({ date: "2024-01-03", value: 1 });
    expect(out.at(-1)).toEqual({ date: "2024-01-10", value: 8 });
    expect(out).toHaveLength(8);
  });
  it("averages only the sessions inside the window (gaps for holidays)", () => {
    const rows = [
      { date: "2024-01-01", value: 10 },
      { date: "2024-01-02", value: 20 },
      { date: "2024-01-05", value: 40 },
    ];
    // Window for 5 Jan with N=3: 3–5 Jan, one session.
    expect(rollingAverage(rows, 3).at(-1)).toEqual({ date: "2024-01-05", value: 40 });
  });
});

describe("rollingYoy", () => {
  it("compares the N-day average with the same N days a year earlier", () => {
    // Flat 100 in 2023, flat 120 in 2024: +20% once both windows are whole.
    const rows = [...series("2023-01-02", 365, () => 100), ...series("2024-01-02", 120, () => 120)];
    const out = rollingYoy(rows, 30);
    expect(out[0].date).toBe(firstRollingYoyDate("2023-01-02", 30));
    expect(out[0].date).toBe("2024-01-31");
    expect(out[0].value).toBeCloseTo(0.2, 10);
  });
  it("uses averages, not single days", () => {
    // Year 1 steady 100; year 2 alternates 90 / 130 (avg 110 over even windows).
    const rows = [...series("2023-01-01", 366, () => 100), ...series("2024-01-02", 60, (i) => (i % 2 ? 130 : 90))];
    const out = rollingYoy(rows, 2);
    for (const p of out.filter((x) => x.date >= "2024-01-03")) expect(p.value).toBeCloseTo(0.1, 10);
  });
  it("starts later with a longer window", () => {
    expect(firstRollingYoyDate("2023-01-02", 1)).toBe("2024-01-02");
    expect(firstRollingYoyDate("2022-04-01", 30)).toBe("2023-04-30");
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
