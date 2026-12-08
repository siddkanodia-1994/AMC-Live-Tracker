import { describe, expect, it } from "vitest";
import { chartBand, computeTargetPrices, SCENARIO_KEYS, type TargetPriceInputs } from "./target-price";
import { computeRegressionResult } from "../amc-stock/regression-engine";
import { computeModelRatioLadder, modelRatioPrice } from "../amc-stock/model-ratio";
import { whatIfStartingAum } from "../amc-stock/aum-what-if";
import type { AumHistoryPoint, AmcStockPricePoint } from "../aum/history";

// ~400 weekdays of AUM rising with a wobble, and a price that tracks it
// with its own deterministic noise -- enough for a 3Y-range regression.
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

const HDFC_MANUAL: TargetPriceInputs["manual"] = {
  noOfSharesCr: 42.9,
  patFy28eCr: 4066.23,
  targetPeBear: 32,
  targetPeBase: 37,
  targetPeBull: 42,
  discountRateFy27Pct: 0.2,
  discountRateFy26Pct: 0.1,
  revenueFy28eCr: null,
  targetMcapSalesBear: null,
  targetMcapSalesBase: null,
  targetMcapSalesBull: null,
};

function inputs(overrides: Partial<TargetPriceInputs> = {}): TargetPriceInputs {
  return {
    ...series(),
    ratioRange: "3y",
    ratioHistoryDays: 45,
    ratioTodayDays: 45,
    bestFitRange: "3y",
    bestFitMaDays: 45,
    extraLagDays: 0,
    bestFitAumDays: 45,
    manual: HDFC_MANUAL,
    mcapSalesSeries: [
      { date: "2026-10-01", value: 26 },
      { date: "2026-10-02", value: 30 },
      { date: "2026-10-05", value: 28 },
    ],
    cmpInr: 2619.6,
    ...overrides,
  };
}

describe("computeTargetPrices", () => {
  it("PE: FY28E PAT × target PE ÷ shares, discounted two periods (Fortnightly's FY26 stage)", () => {
    const t = computeTargetPrices(inputs());
    // HDFC, 9 Nov 2026: 4066.23 × 37 ÷ 42.9 ÷ (1.2 × 1.1) ≈ 2,657
    expect(t.methods.pe.base).toBeCloseTo((4066.23 * 37) / 42.9 / (1.2 * 1.1), 6);
    expect(Math.round(t.methods.pe.base!)).toBe(2657);
    expect(t.methods.pe.bear).toBeCloseTo((4066.23 * 32) / 42.9 / 1.32, 6);
    expect(t.upside.pe.base).toBeCloseTo(t.methods.pe.base! / 2619.6 - 1, 12);
  });

  it("Ratio: mean ∓ 1 SD × today's N-day-avg AUM; Base equals the regression's price at mean ratio", () => {
    const inp = inputs();
    const t = computeTargetPrices(inp);
    const r = computeRegressionResult(inp.aumHistory, inp.stockPriceSeries, { maWindow: 45, extraLagDays: 0, range: "3y" })!;
    expect(t.methods.ratio.base).toBeCloseTo(r.priceAtMeanRatio!, 6);
    expect(t.methods.ratio.bear).toBeCloseTo((r.ratioMean! - r.ratioStdDev!) * t.ratioAumCr!, 6);
    expect(t.methods.ratio.bull).toBeCloseTo((r.ratioMean! + r.ratioStdDev!) * t.ratioAumCr!, 6);
    expect(t.ratioFit).toEqual({ sessions: r.n, mean: r.ratioMean, sd: r.ratioStdDev });
    // Live today's AUM keeps the 45D-avg mean and SD, times the live AUM.
    const live = computeTargetPrices(inputs({ ratioTodayDays: 0 }));
    expect(live.ratioAumCr).toBeCloseTo(inp.aumHistory.at(-1)!.liveAumCr, 6);
    expect(live.methods.ratio.base).toBeCloseTo(r.ratioMean! * inp.aumHistory.at(-1)!.liveAumCr, 6);
    expect(live.methods.ratio.base).not.toBeCloseTo(t.methods.ratio.base!, 2);
  });

  it("Ratio: its own period and history average drive the mean and SD; today's AUM stays as picked", () => {
    const inp = inputs({ ratioRange: "6m", ratioHistoryDays: 20, ratioTodayDays: 45 });
    const t = computeTargetPrices(inp);
    const r = computeRegressionResult(inp.aumHistory, inp.stockPriceSeries, { maWindow: 20, extraLagDays: 0, range: "6m" })!;
    const aum45 = whatIfStartingAum(inp.aumHistory.map((d) => d.liveAumCr), 45)!;
    expect(t.ratioAumCr).toBeCloseTo(aum45, 6);
    expect(t.methods.ratio.base).toBeCloseTo(r.ratioMean! * aum45, 6);
    expect(t.methods.ratio.bull).toBeCloseTo((r.ratioMean! + r.ratioStdDev!) * aum45, 6);
    expect(t.ratioFit?.sessions).toBe(r.n);
  });

  it("Best fit: its own period and moving average", () => {
    const inp = inputs({ bestFitRange: "1y", bestFitMaDays: 20, bestFitAumDays: 0 });
    const t = computeTargetPrices(inp);
    const line = computeRegressionResult(inp.aumHistory, inp.stockPriceSeries, { maWindow: 20, extraLagDays: 0, range: "1y" })!;
    const aum = inp.aumHistory.at(-1)!.liveAumCr;
    expect(t.methods.bestFit.base).toBeCloseTo(line.slope * aum + line.intercept, 6);
    expect(t.bestFitLine).toEqual({ sessions: line.n, r2: line.r2, slope: line.slope });
  });

  it("Best fit model: the line at Today's AUM (the regression target) × (1 + SD level × SD %), SD % the SD of Share price ÷ Best fit", () => {
    const inp = inputs({ bestFitAumDays: 5 });
    const t = computeTargetPrices(inp);
    const line = computeRegressionResult(inp.aumHistory, inp.stockPriceSeries, { maWindow: 45, extraLagDays: 0, range: "3y" })!;
    const sd = computeModelRatioLadder(line)!.stdDev;
    const aum = whatIfStartingAum(inp.aumHistory.map((d) => d.liveAumCr), 5)!;
    const target = line.slope * aum + line.intercept;
    expect(t.bestFitBasis).toBe("bestFitModel");
    expect(t.bestFitAumCr).toBeCloseTo(aum, 6);
    expect(t.bestFitSd).toEqual({ target: expect.any(Number), sd, autoSd: sd, typed: false });
    expect(t.bestFitSd!.target).toBeCloseTo(target, 6);
    // Mean ±1 SD (the built-in levels): Base is the target itself.
    expect(t.methods.bestFit.base).toBeCloseTo(target, 6);
    expect(t.methods.bestFit.bear).toBeCloseTo(target * (1 - sd), 6);
    expect(t.methods.bestFit.bull).toBeCloseTo(target * (1 + sd), 6);
    // At 45D the target is the table's own Model fair value.
    const at45 = computeTargetPrices(inputs());
    expect(at45.methods.bestFit.base).toBeCloseTo(line.fairValueAtLatest, 6);
  });

  it("Best fit model follows the SD levels: HDFC's Base at −0.5 SD from the target, Bear / Bull ±1 SD % of Base", () => {
    const inp = inputs({ sdLevels: { base: -0.5, spread: 1 } });
    const t = computeTargetPrices(inp);
    const line = computeRegressionResult(inp.aumHistory, inp.stockPriceSeries, { maWindow: 45, extraLagDays: 0, range: "3y" })!;
    const sd = computeModelRatioLadder(line)!.stdDev;
    const target = t.bestFitSd!.target!;
    const base = target * (1 - 0.5 * sd);
    expect(t.methods.bestFit.base).toBeCloseTo(base, 6);
    expect(t.methods.bestFit.bear).toBeCloseTo(base * (1 - sd), 6);
    expect(t.methods.bestFit.bull).toBeCloseTo(base * (1 + sd), 6);
    // Bear / Bull sit exactly SD % either side of Base.
    expect(t.methods.bestFit.bull! / t.methods.bestFit.base! - 1).toBeCloseTo(sd, 9);
    expect(1 - t.methods.bestFit.bear! / t.methods.bestFit.base!).toBeCloseTo(sd, 9);
    expect(t.bestFitModel).toBeNull();
  });

  it("Best fit model: a typed SD % replaces the auto one; a bad one is ignored", () => {
    const auto = computeTargetPrices(inputs());
    const typed = computeTargetPrices(inputs({ bestFitSdPct: 5 }));
    const target = auto.bestFitSd!.target!;
    expect(typed.bestFitSd).toEqual({ target: auto.bestFitSd!.target, sd: 0.05, autoSd: auto.bestFitSd!.autoSd, typed: true });
    expect(typed.methods.bestFit.bear).toBeCloseTo(target * 0.95, 6);
    expect(typed.methods.bestFit.bull).toBeCloseTo(target * 1.05, 6);
    for (const bad of [0, -3, 100, Number.NaN, null]) {
      expect(computeTargetPrices(inputs({ bestFitSdPct: bad })).methods.bestFit).toEqual(auto.methods.bestFit);
    }
  });

  it("a −2 SD Base puts Bear / Base / Bull at −3 / −2 / −1 SD on every method", () => {
    const mean = computeTargetPrices(inputs({ sdLevels: { base: 0, spread: 1 } }));
    const low = computeTargetPrices(inputs({ sdLevels: { base: -2, spread: 1 } }));
    // Ratio is linear in the SD level: −1 SD here is the default's Bear, and the steps are equal.
    expect(low.methods.ratio.bull).toBeCloseTo(mean.methods.ratio.bear!, 6);
    const step = mean.methods.ratio.base! - mean.methods.ratio.bear!;
    expect(low.methods.ratio.bull! - low.methods.ratio.base!).toBeCloseTo(step, 6);
    expect(low.methods.ratio.base! - low.methods.ratio.bear!).toBeCloseTo(step, 6);
    expect(low.sdLevels).toEqual({ base: -2, spread: 1 });
  });

  it("Best fit model: a level that would take the price to 0 or below is blank and drops out of the Average", () => {
    // 40% per SD, Base −1.5 SD (1 − 0.6 = 0.4), Bear 3 SD below Base: 1 − 1.2 < 0.
    const t = computeTargetPrices(inputs({ bestFitSdPct: 40, sdLevels: { base: -1.5, spread: 3 } }));
    expect(t.methods.bestFit.bear).toBeNull();
    expect(t.methods.bestFit.base).toBeCloseTo(t.bestFitSd!.target! * 0.4, 6);
    expect(t.methods.bestFit.bull).toBeCloseTo(t.bestFitSd!.target! * 0.4 * 2.2, 6);
    expect(t.averageCount.bear).toBe(t.averageCount.base - 1);
    // A target at or below 0 (a line read far below its range) blanks every level, never a negative price.
    // Steeper prices (p' = 2p − 1500, still ~₹2,300 at today's AUM) give a line that crosses 0 well above AUM 1.
    const steep = series().stockPriceSeries.map((p) => ({ ...p, priceInr: 2 * p.priceInr - 1500 }));
    const negative = computeTargetPrices(inputs({ stockPriceSeries: steep, bestFitAumDays: -1, bestFitCustomAumCr: 1 }));
    expect(negative.bestFitSd!.target!).toBeLessThan(0);
    expect(negative.methods.bestFit).toEqual({ bear: null, base: null, bull: null });
  });

  it("Best fit on Model SD: the Regression tab's Share price ÷ Model levels -- its period / MA, today's model value × (mean ∓ 1 SD)", () => {
    const inp = inputs({ bestFitBasis: "modelSd", modelSd: { range: "3y", maDays: 45 } });
    const t = computeTargetPrices(inp);
    const line = computeRegressionResult(inp.aumHistory, inp.stockPriceSeries, { maWindow: 45, extraLagDays: 0, range: "3y" })!;
    const ladder = computeModelRatioLadder(line)!;
    expect(t.bestFitModel).toEqual({ modelValue: ladder.modelValue, mean: ladder.meanRatio, sd: ladder.stdDev, range: "3y", maDays: 45 });
    expect(t.bestFitBasis).toBe("modelSd");
    // Model SD has no regression target or SD % of its own; the auto SD is still there for the SD % box.
    expect(t.bestFitSd).toEqual({ target: null, sd: null, autoSd: ladder.stdDev, typed: false });
    // A typed Best fit model SD % never moves Model SD.
    expect(computeTargetPrices({ ...inp, bestFitSdPct: 5 }).methods.bestFit).toEqual(t.methods.bestFit);
    // Its own period / MA, not Best fit's: a 1Y · 20D Regression tab gives that tab's ladder.
    const reg = computeTargetPrices(inputs({ bestFitBasis: "modelSd", modelSd: { range: "1y", maDays: 20 } }));
    const regLadder = computeModelRatioLadder(computeRegressionResult(inp.aumHistory, inp.stockPriceSeries, { maWindow: 20, extraLagDays: 0, range: "1y" }))!;
    expect(reg.methods.bestFit.base).toBeCloseTo(modelRatioPrice(regLadder, 0), 6);
    expect(t.methods.bestFit.bear).toBeCloseTo(line.fairValueAtLatest * (ladder.meanRatio - ladder.stdDev), 6);
    expect(t.methods.bestFit.base).toBeCloseTo(line.fairValueAtLatest * ladder.meanRatio, 6);
    expect(t.methods.bestFit.bull).toBeCloseTo(line.fairValueAtLatest * (ladder.meanRatio + ladder.stdDev), 6);
  });

  it("SD levels: one Base + spread moves every SD-based method together", () => {
    const inp = inputs({ manual: { ...HDFC_MANUAL, revenueFy28eCr: 6000 }, sdLevels: { base: -0.5, spread: 1 }, bestFitBasis: "modelSd", modelSd: { range: "3y", maDays: 45 } });
    const t = computeTargetPrices(inp);
    const r = computeRegressionResult(inp.aumHistory, inp.stockPriceSeries, { maWindow: 45, extraLagDays: 0, range: "3y" })!;
    const ladder = computeModelRatioLadder(r)!;
    const aum = t.ratioAumCr!;
    expect(t.methods.ratio.bear).toBeCloseTo((r.ratioMean! - 1.5 * r.ratioStdDev!) * aum, 6);
    expect(t.methods.ratio.base).toBeCloseTo((r.ratioMean! - 0.5 * r.ratioStdDev!) * aum, 6);
    expect(t.methods.ratio.bull).toBeCloseTo((r.ratioMean! + 0.5 * r.ratioStdDev!) * aum, 6);
    expect(t.methods.bestFit.bear).toBeCloseTo(modelRatioPrice(ladder, -1.5), 6);
    expect(t.methods.bestFit.bull).toBeCloseTo(modelRatioPrice(ladder, 0.5), 6);
    // Mcap / Sales band (mean 28, SD 2): 25 / 27 / 29.
    expect(t.mcapSalesMultiples).toEqual({ bear: 25, base: 27, bull: 29 });
    // Typed PEs are kept as typed.
    expect(t.peMultiples).toEqual({ bear: 32, base: 37, bull: 42 });
    expect(t.sdLevels).toEqual({ base: -0.5, spread: 1 });
    // Mean ±1 SD is the default and the old levels.
    expect(computeTargetPrices(inputs()).sdLevels).toEqual({ base: 0, spread: 1 });
  });

  it("PE: a blank multiple comes from the PE band at the SD levels; a typed one is used as is", () => {
    const peSeries = [
      { date: "2026-10-01", value: 36 },
      { date: "2026-10-02", value: 40 },
      { date: "2026-10-05", value: 38 },
    ];
    const t = computeTargetPrices(inputs({ peSeries, manual: { ...HDFC_MANUAL, targetPeBear: null, targetPeBull: null } }));
    expect(t.peBand).toEqual({ mean: 38, sd: 2 });
    expect(t.peMultiples).toEqual({ bear: 36, base: 37, bull: 40 });
    expect(t.peFromBand).toEqual({ bear: true, base: false, bull: true });
    expect(t.methods.pe.bear).toBeCloseTo((4066.23 * 36) / 42.9 / 1.32, 6);
    expect(t.methods.pe.base).toBeCloseTo((4066.23 * 37) / 42.9 / 1.32, 6);
  });

  it("Bands: measured over the charts' window, All capped at the Ratio / Regression history's start", () => {
    const s = [
      { date: "2022-06-01", value: 100 },
      { date: "2023-01-02", value: 26 },
      { date: "2026-10-02", value: 30 },
    ];
    expect(chartBand(s, "all", null)).toEqual({ mean: 52, sd: expect.any(Number) });
    expect(chartBand(s, "all", "2023-01-02")).toEqual({ mean: 28, sd: expect.any(Number) });
    const t = computeTargetPrices(inputs({ bandRange: "all", bandAllFrom: "2026-10-01" }));
    expect(t.bandWindow).toEqual({ range: "all", capped: true });
  });

  it("Bands on a From date: the date, or the Ratio / Regression start when the date is earlier", () => {
    const s = [
      { date: "2022-06-01", value: 100 },
      { date: "2023-01-02", value: 26 },
      { date: "2024-06-03", value: 28 },
      { date: "2026-10-02", value: 30 },
    ];
    expect(chartBand(s, "from:2024-06-01", "2023-01-02")).toEqual({ mean: 29, sd: expect.any(Number) });
    expect(chartBand(s, "from:2020-01-01", "2023-01-02")).toEqual({ mean: 28, sd: expect.any(Number) });
    const t = computeTargetPrices(inputs({ bandRange: "from:2020-01-01", bandAllFrom: "2026-10-01" }));
    expect(t.bandWindow).toEqual({ range: "from:2020-01-01", capped: true });
  });

  it("Ratio and Best fit on a From date use the same days as that date's cutoff", () => {
    const from = inputs().aumHistory[Math.floor(inputs().aumHistory.length / 2)].date;
    const t = computeTargetPrices(inputs({ ratioRange: `from:${from}` }));
    const r = computeRegressionResult(inputs().aumHistory, inputs().stockPriceSeries, { maWindow: 45, extraLagDays: 0, range: `from:${from}` })!;
    expect(t.ratioFit?.mean).toBeCloseTo(r.ratioMean!, 12);
    expect(t.ratioFit?.sessions).toBeLessThan(computeTargetPrices(inputs({ ratioRange: "all" })).ratioFit!.sessions);
  });

  it("Best fit model (the default) moves with the SD setting, unlike the old AUM −/+ %", () => {
    const plain = computeTargetPrices(inputs());
    const shifted = computeTargetPrices(inputs({ sdLevels: { base: -1, spread: 2 } }));
    expect(plain.bestFitBasis).toBe("bestFitModel");
    expect(shifted.methods.bestFit.base).toBeCloseTo(plain.bestFitSd!.target! * (1 - plain.bestFitSd!.sd!), 6);
    expect(shifted.methods.bestFit.base).toBeLessThan(plain.methods.bestFit.base!);
  });

  it("Custom: Ratio and Best fit use their own typed AUM, unaffected by each other", () => {
    const t = computeTargetPrices(inputs({ ratioTodayDays: -1, ratioCustomAumCr: 500000, bestFitAumDays: -1, bestFitCustomAumCr: 450000 }));
    const base = computeTargetPrices(inputs());
    const r = computeRegressionResult(inputs().aumHistory, inputs().stockPriceSeries, { maWindow: 45, extraLagDays: 0, range: "3y" })!;
    expect(t.ratioAumCr).toBe(500000);
    expect(t.methods.ratio.base).toBeCloseTo(r.ratioMean! * 500000, 6);
    expect(t.bestFitAumCr).toBe(450000);
    expect(t.methods.bestFit.base).toBeCloseTo(r.slope * 450000 + r.intercept, 6);
    expect(t.methods.bestFit.bull).toBeCloseTo((r.slope * 450000 + r.intercept) * (1 + computeModelRatioLadder(r)!.stdDev), 6);
    // The other two methods don't move.
    expect(t.methods.pe).toEqual(base.methods.pe);
    expect(t.methods.mcapSales).toEqual(base.methods.mcapSales);
  });

  it("Custom with nothing typed starts from the 45-day average, never from the live value", () => {
    const inp = inputs({ ratioTodayDays: -1, bestFitAumDays: -1, bestFitCustomAumCr: 0 });
    const t = computeTargetPrices(inp);
    const aum45 = whatIfStartingAum(inp.aumHistory.map((d) => d.liveAumCr), 45)!;
    expect(t.ratioAumCr).toBeCloseTo(aum45, 6);
    expect(t.bestFitAumCr).toBeCloseTo(aum45, 6);
  });

  it("Mcap / Sales: blank multiples use the chart's −1 SD / Mean / +1 SD; typed ones override", () => {
    const band = chartBand([
      { date: "2026-10-01", value: 26 },
      { date: "2026-10-02", value: 30 },
      { date: "2026-10-05", value: 28 },
    ])!;
    expect(band.mean).toBeCloseTo(28, 12);
    expect(band.sd).toBeCloseTo(2, 12); // sample SD
    const withRevenue = computeTargetPrices(inputs({ manual: { ...HDFC_MANUAL, revenueFy28eCr: 6000 } }));
    expect(withRevenue.mcapSalesMultiples).toEqual({ bear: 26, base: 28, bull: 30 });
    expect(withRevenue.mcapSalesFromBand).toEqual({ bear: true, base: true, bull: true });
    expect(withRevenue.methods.mcapSales.base).toBeCloseTo((6000 * 28) / 42.9 / 1.32, 6);

    const typed = computeTargetPrices(inputs({ manual: { ...HDFC_MANUAL, revenueFy28eCr: 6000, targetMcapSalesBull: 35 } }));
    expect(typed.mcapSalesMultiples.bull).toBe(35);
    expect(typed.mcapSalesFromBand.bull).toBe(false);
    expect(typed.methods.mcapSales.bull).toBeCloseTo((6000 * 35) / 42.9 / 1.32, 6);
  });

  it("drops a method with missing inputs from the Average and counts the rest", () => {
    const equal = { ratio: 25, bestFit: 25, pe: 25, mcapSales: 25 };
    const t = computeTargetPrices(inputs({ weights: equal })); // no FY28E revenue -> Mcap / Sales blank
    expect(t.methods.mcapSales).toEqual({ bear: null, base: null, bull: null });
    expect(t.averageCount).toEqual({ bear: 3, base: 3, bull: 3 });
    const m = t.methods;
    expect(t.average.base).toBeCloseTo((m.ratio.base! + m.bestFit.base! + m.pe.base!) / 3, 9);
    expect(t.upside.average.base).toBeCloseTo(t.average.base! / 2619.6 - 1, 12);

    const noFortnightly = computeTargetPrices(
      inputs({
        manual: { ...HDFC_MANUAL, noOfSharesCr: null, patFy28eCr: null, targetPeBear: null, targetPeBase: null, targetPeBull: null },
      })
    );
    expect(noFortnightly.methods.pe).toEqual({ bear: null, base: null, bull: null });
    expect(noFortnightly.averageCount.base).toBe(2);
  });

  it("weights the Average 35 / 10 / 50 / 5 by default", () => {
    const t = computeTargetPrices(inputs({ manual: { ...HDFC_MANUAL, revenueFy28eCr: 6000 } }));
    const m = t.methods;
    for (const k of SCENARIO_KEYS) {
      expect(t.average[k]).toBeCloseTo(0.35 * m.ratio[k]! + 0.1 * m.bestFit[k]! + 0.5 * m.pe[k]! + 0.05 * m.mcapSales[k]!, 9);
    }
    expect(t.averageShares).toEqual({ ratio: 0.35, bestFit: 0.1, pe: 0.5, mcapSales: 0.05 });
  });

  it("rescales the weights of the methods that count back to 100%", () => {
    // Mcap / Sales blank: 35 / 10 / 50 over 95.
    const t = computeTargetPrices(inputs());
    const m = t.methods;
    expect(t.average.base).toBeCloseTo((35 * m.ratio.base! + 10 * m.bestFit.base! + 50 * m.pe.base!) / 95, 9);
    expect(t.averageShares.mcapSales).toBeNull();
    expect(t.averageShares.pe).toBeCloseTo(50 / 95, 12);
    // A set that doesn't add up to 100, and a 0% method, scale the same way.
    const odd = computeTargetPrices(inputs({ weights: { ratio: 40, bestFit: 0, pe: 40, mcapSales: 30 } }));
    expect(odd.average.base).toBeCloseTo((odd.methods.ratio.base! + odd.methods.pe.base!) / 2, 9);
    expect(odd.averageCount.base).toBe(2);
    const none = computeTargetPrices(inputs({ weights: { ratio: 0, bestFit: 0, pe: 0, mcapSales: 0 } }));
    expect(none.average).toEqual({ bear: null, base: null, bull: null });
  });

  it("returns no upside without a current price", () => {
    const t = computeTargetPrices(inputs({ cmpInr: null }));
    expect(t.methods.ratio.base).not.toBeNull();
    expect(t.upside.ratio.base).toBeNull();
  });
});
