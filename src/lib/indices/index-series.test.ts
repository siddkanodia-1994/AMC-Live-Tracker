import { describe, expect, it } from "vitest";
import { periodExits, indexLedgerPoints, istDateOf, latestWithChange, parseNiftyMacroHistory, parseNiftyMacroLive } from "./index-series";

describe("parseNiftyMacroHistory", () => {
  it("keeps each index's closes from Apr 2022 on, sorted, and the last date", () => {
    const rows = [
      { date: "2026-12-10", NIFTY_50: { close: 25719.45, pe: 21 }, NIFTY_IT: { close: 34495.1 } },
      { date: "2022-03-31", NIFTY_50: { close: 17464.75 } },
      { date: "2022-04-01", NIFTY_50: { close: 17670.45 }, NIFTY_PVT_BANK: { close: 1 } },
      { date: "2026-12-09", NIFTY_50: { close: 25963.35 }, NIFTY_IT: { close: null } },
      { bad: true },
    ];
    const out = parseNiftyMacroHistory(rows);
    expect(out.lastDate).toBe("2026-12-10");
    expect(out.series.NIFTY_50).toEqual([
      ["2022-04-01", 17670.45],
      ["2026-12-09", 25963.35],
      ["2026-12-10", 25719.45],
    ]);
    expect(out.series.NIFTY_IT).toEqual([["2026-12-10", 34495.1]]);
    expect(out.series.NIFTY_AUTO).toEqual([]);
  });

  it("returns empty series for a non-array body", () => {
    expect(parseNiftyMacroHistory({}).lastDate).toBeNull();
  });
});

describe("parseNiftyMacroLive", () => {
  it("reads levels, and none when stale", () => {
    const live = parseNiftyMacroLive({ NIFTY_50: 25880.75, NIFTY_REALTY: 940, bondYield: 0.07, marketOpen: true, asOf: "2026-12-11T07:54:16.798Z" });
    expect(live).toEqual({ marketOpen: true, asOf: "2026-12-11T07:54:16.798Z", levels: { NIFTY_50: 25880.75, NIFTY_REALTY: 940 } });
    expect(parseNiftyMacroLive({ marketOpen: true, stale: true, asOf: "x", NIFTY_50: 1 }).levels).toEqual({});
  });
});

describe("indexLedgerPoints", () => {
  const closes: [string, number][] = [
    ["2025-10-21", 25000], // Muhurat: left out
    ["2026-12-09", 100],
    ["2026-12-10", 110],
  ];

  it("adds today's live level after the last stored close", () => {
    const out = indexLedgerPoints(closes, { value: 121, asOf: "2026-12-11T07:54:16Z" });
    expect(out.liveDate).toBe("2026-12-11");
    expect(out.points.map((p) => p.date)).toEqual(["2026-12-09", "2026-12-10", "2026-12-11"]);
    expect(latestWithChange(out.points)?.change).toBeCloseTo(0.1);
  });

  it("keeps the stored close once that day is stored", () => {
    const out = indexLedgerPoints(closes, { value: 999, asOf: "2026-12-10T12:00:00Z" });
    expect(out.liveDate).toBeNull();
    expect(out.points.at(-1)).toEqual({ date: "2026-12-10", value: 110 });
  });

  it("uses the IST day of the live time", () => {
    expect(istDateOf("2026-12-10T19:00:00Z")).toBe("2026-12-11");
  });
});

describe("periodExits", () => {
  it("keeps each period's last close", () => {
    const ex = periodExits([
      { date: "2026-03-30", value: 20528 },
      { date: "2026-03-27", value: 20000 },
      { date: "2026-04-01", value: 20700 },
      { date: "2026-12-11", value: 24112 },
    ]);
    expect(ex.get("fy|FY 2026")).toEqual({ value: 20528, date: "2026-03-30" });
    expect(ex.get("q|Q4 FY 2026")?.value).toBe(20528);
    expect(ex.get("fy|FY 2027")?.value).toBe(24112);
    expect(ex.get("q|Q1 FY 2027")?.value).toBe(20700);
    expect(ex.get("m|FY 2027 December")?.value).toBe(24112);
  });
});
