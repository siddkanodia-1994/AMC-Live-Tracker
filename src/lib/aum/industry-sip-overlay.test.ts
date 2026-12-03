import { describe, expect, it } from "vitest";
import {
  bestLeadLag,
  completeMonthlyAverages,
  leadLagText,
  monthlyAverages,
  pearson,
  peDailySeries,
  regressionRatioSeries,
  sipCorrelation,
} from "./industry-sip-overlay";
import { shiftMonth } from "./industry-sip";
import { computeRegressionResult } from "../amc-stock/regression-engine";
import { computeModelRatioLadder } from "../amc-stock/model-ratio";
import { computeRatioLadder, ratioDailySeries } from "../valuation/ratio-ladder";
import type { AumHistoryPoint, AmcStockPricePoint } from "./history";

// ~400 weekdays of AUM rising with a wobble and a price tracking it (as ratio-ladder.test.ts).
function series(): { aumHistory: AumHistoryPoint[]; stockPriceSeries: AmcStockPricePoint[] } {
  const aumHistory: AumHistoryPoint[] = [];
  const stockPriceSeries: AmcStockPricePoint[] = [];
  const d = new Date("2025-03-03T00:00:00Z");
  let i = 0;
  while (aumHistory.length < 400) {
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      const date = d.toISOString().slice(0, 10);
      const aum = 300000 + i * 300 + 4000 * Math.sin(i / 9);
      aumHistory.push({ date, liveAumCr: aum, reportedAumCr: aum, reportPeriod: "2026-09" });
      stockPriceSeries.push({ date, priceInr: 0.005 * aum + 400 + 25 * Math.sin(i / 4) });
      i++;
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return { aumHistory, stockPriceSeries };
}

// 24 months from Jan 2024 with a wavy SIP YoY %.
const MONTHS = Array.from({ length: 24 }, (_, i) => shiftMonth("2024-01", i));
const SIP = new Map(MONTHS.map((m, i) => [m, 0.3 + 0.1 * Math.sin(i / 2) + 0.01 * i]));

describe("the AMC lines' sources", () => {
  it("Ratio: the same days and values the Ratio ladder is built from", () => {
    const { aumHistory, stockPriceSeries } = series();
    for (const aumOnlyAveraging of [true, false]) {
      const opts = { maDays: 10, range: "1y" as const, aumOnlyAveraging };
      const rows = ratioDailySeries(aumHistory, stockPriceSeries, opts);
      const ladder = computeRatioLadder(aumHistory, stockPriceSeries, opts)!;
      expect(rows.length).toBe(ladder.n);
      expect(rows[0].date).toBe(ladder.from);
      expect(rows.at(-1)!.date).toBe(ladder.to);
      expect(rows.at(-1)!.value).toBeCloseTo(ladder.currentRatio, 12);
      expect(rows.reduce((s, r) => s + r.value, 0) / rows.length).toBeCloseTo(ladder.meanRatio, 12);
    }
  });

  it("Regression ratio: the Regression tab's Close ÷ Model, session by session", () => {
    const { aumHistory, stockPriceSeries } = series();
    const fit = computeRegressionResult(aumHistory, stockPriceSeries, { maWindow: 10, extraLagDays: 0, range: "1y" });
    const ladder = computeModelRatioLadder(fit)!;
    expect(regressionRatioSeries(fit)).toEqual(ladder.points.map((p) => ({ date: p.date, value: p.ratio })));
    expect(regressionRatioSeries(null)).toEqual([]);
  });

  it("PE: blank days dropped, from the chart's first month on", () => {
    const pts = [
      { date: "2023-11-30", pe: 30 },
      { date: "2023-12-01", pe: null },
      { date: "2023-12-04", pe: 31.5 },
    ];
    expect(peDailySeries(pts, "2023-12-01")).toEqual([{ date: "2023-12-04", value: 31.5 }]);
    expect(peDailySeries(pts, null)).toEqual([
      { date: "2023-11-30", value: 30 },
      { date: "2023-12-04", value: 31.5 },
    ]);
  });
});

describe("month averages and correlation", () => {
  it("averages each month's days", () => {
    const m = monthlyAverages([
      { date: "2026-09-29", value: 1 },
      { date: "2026-09-30", value: 3 },
      { date: "2026-10-01", value: 5 },
    ]);
    expect([...m]).toEqual([
      ["2026-09", 2],
      ["2026-10", 5],
    ]);
  });

  it("pearson: ±1 for straight lines, null when a side doesn't move", () => {
    expect(pearson([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 12);
    expect(pearson([1, 2, 3], [3, 2, 1])).toBeCloseTo(-1, 12);
    expect(pearson([1, 2, 3], [5, 5, 5])).toBeNull();
    expect(pearson([1], [1])).toBeNull();
  });

  it("pairs only months both have, and needs 6 of them", () => {
    const line = new Map(MONTHS.slice(0, 5).map((m) => [m, SIP.get(m)! * 2]));
    expect(sipCorrelation(SIP, line, MONTHS)).toBeNull();
    const six = new Map(MONTHS.slice(0, 6).map((m) => [m, SIP.get(m)! * 2]));
    expect(sipCorrelation(SIP, six, MONTHS)).toEqual({ r: expect.closeTo(1, 12), n: 6 });
  });

  it("lead / lag: finds the shift where the AMC line repeats SIP two months later", () => {
    // line in month m + 2 = SIP in month m (and a little noise elsewhere).
    const line = new Map(MONTHS.map((m, i) => [shiftMonth(m, 2), SIP.get(m)! * 50 + 1 + 0.001 * Math.cos(i * 7)]));
    const best = bestLeadLag(SIP, line, MONTHS)!;
    expect(best.shift).toBe(2);
    expect(best.r).toBeGreaterThan(0.99);
    // Every shift is judged on the same months: those with the line at m − 3 … m + 3 (Jun 2024 – Nov 2025).
    expect(best.n).toBe(18);
    expect(leadLagText(best.shift, "Ratio")).toBe("SIP leads by 2 months");
    // Reversed: the line runs a month ahead of SIP.
    const ahead = new Map(MONTHS.map((m) => [shiftMonth(m, -1), SIP.get(m)!]));
    expect(bestLeadLag(SIP, ahead, MONTHS)!.shift).toBe(-1);
    expect(leadLagText(-1, "PE ratio")).toBe("PE ratio leads by 1 month");
    expect(leadLagText(0, "PE ratio")).toBe("same month");
  });

  it("lead / lag can't pick a shift for losing its awkward edge months", () => {
    // A line that matches SIP except one wild first month: a shift that simply drops
    // that month would look better on its own pairs, but all shifts share the same months.
    const line = new Map(MONTHS.map((m, i) => [m, i === 0 ? 99 : SIP.get(m)!]));
    const best = bestLeadLag(SIP, line, MONTHS)!;
    expect(best.shift).toBe(0);
    expect(best.r).toBeCloseTo(1, 12);
  });

  it("leaves the running month out of the month averages", () => {
    const rows = [
      { date: "2026-11-27", value: 2 },
      { date: "2026-12-01", value: 9 },
    ];
    expect([...completeMonthlyAverages(rows, "2026-12")]).toEqual([["2026-11", 2]]);
    expect([...completeMonthlyAverages(rows, null)]).toEqual([
      ["2026-11", 2],
      ["2026-12", 9],
    ]);
  });

  it("keeps the sign of a strong negative correlation", () => {
    const inverse = new Map(MONTHS.map((m) => [m, 2 - SIP.get(m)!]));
    const best = bestLeadLag(SIP, inverse, MONTHS)!;
    expect(best.shift).toBe(0);
    expect(best.r).toBeCloseTo(-1, 12);
  });
});
