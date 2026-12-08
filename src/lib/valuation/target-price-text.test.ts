import { describe, expect, it } from "vitest";
import type { TargetPriceTable } from "./target-price";
import type { ValuationSettings } from "./target-price-inputs";
import { dayText, methodDetails, methodTag, multipleSourceText, weightMixText, weightsRescaled } from "./target-price-text";
import { CUSTOM_AUM_DAYS } from "./valuation-settings";

const LEVELS = { base: -0.5, spread: 1 };
const ALL_BAND = { bear: true, base: true, bull: true };
const NO_BAND = { bear: false, base: false, bull: false };

// HDFC on 1 Dec 2026 (its Target Price table then), trimmed to what the words read.
const TABLE = {
  ratioAumCr: 476593,
  bestFitAumCr: 476593,
  bestFitBasis: "modelSd",
  ratioFit: { sessions: 744, mean: 0, sd: 0 },
  bestFitLine: { sessions: 744, r2: 0.7512, slope: 1 },
  bestFitModel: { modelValue: 2867, mean: 1, sd: 0.075, range: "from:2023-12-01", maDays: 10 },
  bestFitSd: { target: null, sd: null, autoSd: 0.0749, typed: false },
  peMultiples: { bear: 35.04, base: 38.71, bull: 42.39 },
  peFromBand: ALL_BAND,
  mcapSalesMultiples: { bear: 24.5, base: 27.6, bull: 30.6 },
  mcapSalesFromBand: ALL_BAND,
  sdLevels: LEVELS,
  averageShares: { ratio: 0.3, bestFit: 0.15, pe: 0.5, mcapSales: 0.05 },
} as unknown as TargetPriceTable;

// The same table on Best fit model (2026-12-03): regression target ₹2,869, auto SD 7.49%.
const BEST_FIT_MODEL = {
  bestFitBasis: "bestFitModel",
  bestFitModel: null,
  bestFitSd: { target: 2869, sd: 0.0749, autoSd: 0.0749, typed: false },
} as Partial<TargetPriceTable>;

const SETTINGS = {
  ratioRange: "from:2023-12-01",
  ratioHistoryDays: 10,
  ratioTodayDays: 0,
  bestFitRange: "from:2023-12-01",
  bestFitMaDays: 10,
  bestFitAumDays: 0,
  bestFitBasis: "modelSd",
  weights: { ratio: 30, bestFit: 15, pe: 50, mcapSales: 5 },
} as unknown as ValuationSettings;

const BAND = "From 1 Dec 2023 · 3.0Y";

describe("methodTag: the key figure beside each method", () => {
  it("reads the period, fit and multiples", () => {
    expect(methodTag("ratio", TABLE, SETTINGS)).toBe("From 1 Dec 2023 · 744 sessions");
    expect(methodTag("bestFit", TABLE, SETTINGS)).toBe("R² 0.75 · Model SD");
    expect(methodTag("bestFit", { ...TABLE, ...BEST_FIT_MODEL }, SETTINGS)).toBe("R² 0.75 · SD 7.49%");
    expect(methodTag("bestFit", { ...TABLE, bestFitBasis: "bestFitModel", bestFitSd: { target: 2869, sd: 0.05, autoSd: 0.0749, typed: true } }, SETTINGS)).toBe(
      "R² 0.75 · SD 5.00% typed"
    );
    expect(methodTag("pe", TABLE, SETTINGS)).toBe("35.0 / 38.7 / 42.4x");
    expect(methodTag("mcapSales", TABLE, SETTINGS)).toBe("24.5 / 27.6 / 30.6x");
  });

  it("says when a multiple is typed, in part or whole, or missing", () => {
    expect(methodTag("pe", { ...TABLE, peFromBand: NO_BAND }, SETTINGS)).toBe("override 35.0 / 38.7 / 42.4x");
    expect(methodTag("pe", { ...TABLE, peFromBand: { bear: false, base: true, bull: true } }, SETTINGS)).toBe("35.0 / 38.7 / 42.4x · part override");
    expect(methodTag("mcapSales", { ...TABLE, mcapSalesFromBand: NO_BAND }, SETTINGS)).toBe("typed 24.5 / 27.6 / 30.6x");
    expect(methodTag("pe", { ...TABLE, peMultiples: { bear: null, base: null, bull: null } }, SETTINGS)).toBe("no band data");
  });

  it("drops the sessions or R² when there is no fit", () => {
    expect(methodTag("ratio", { ...TABLE, ratioFit: null }, SETTINGS)).toBe("From 1 Dec 2023");
    expect(methodTag("bestFit", { ...TABLE, bestFitLine: null }, SETTINGS)).toBe("Model SD");
  });
});

describe("methodDetails: the ⓘ lines (the old one-line notes, split)", () => {
  it("Ratio", () => {
    expect(methodDetails("ratio", TABLE, SETTINGS, 2029, BAND)).toEqual([
      ["Ratio", "Share price ÷ 10D-avg equity AUM"],
      ["Period", "From 1 Dec 2023 · 744 sessions"],
      ["Bear / Base / Bull", "The mean ratio at −1.5 SD / −0.5 SD / +0.5 SD"],
      ["Multiplied by", "Today's live AUM, ₹4,76,593 Cr"],
    ]);
    expect(methodDetails("ratio", TABLE, { ...SETTINGS, ratioTodayDays: CUSTOM_AUM_DAYS }, 2029, BAND)[3]).toEqual(["Multiplied by", "Today's custom AUM, ₹4,76,593 Cr"]);
  });

  it("Best fit on Model SD and on Best fit model", () => {
    expect(methodDetails("bestFit", TABLE, SETTINGS, 2029, BAND)).toEqual([
      ["Line", "Share price vs 10D-avg AUM, fitted on From 1 Dec 2023"],
      ["Fit", "R² 0.75 · 744 sessions"],
      ["Bear / Base / Bull", "Share price ÷ Model at −1.5 SD / −0.5 SD / +0.5 SD (Model SD)"],
      ["Multiplied by", "Today's model value, ₹2,867"],
    ]);
    expect(methodDetails("bestFit", { ...TABLE, ...BEST_FIT_MODEL, bestFitLine: null }, SETTINGS, 2029, BAND)).toEqual([
      ["Line", "Share price vs 10D-avg AUM, fitted on From 1 Dec 2023"],
      ["Regression target", "The line at today's live AUM (₹4,76,593 Cr): ₹2,869"],
      ["SD %", "7.49%, 1 SD of Share price ÷ Best fit"],
      ["Bear / Base / Bull", "Base = Target × (1 + Base level × SD %), at −0.5 SD; Bear / Bull = Base × (1 ∓ 1 × SD %)"],
    ]);
    const typed = { ...TABLE, ...BEST_FIT_MODEL, bestFitSd: { target: 2869, sd: 0.05, autoSd: 0.0749, typed: true } } as TargetPriceTable;
    expect(methodDetails("bestFit", typed, SETTINGS, 2029, BAND)[3]).toEqual(["SD %", "5.00%, typed (auto 7.49%)"]);
  });

  it("PE and Mcap / Sales: the band, an override, or a mix", () => {
    expect(methodDetails("pe", TABLE, SETTINGS, 2029, BAND)).toEqual([
      ["Formula", "FY29E PAT × target PE ÷ shares"],
      ["Target PE", "Chart band −1.5 SD / −0.5 SD / +0.5 SD over From 1 Dec 2023 · 3.0Y: 35.0 / 38.7 / 42.4x"],
      ["Discounted", "2 periods, at the FY28 and FY27 rates"],
    ]);
    expect(methodDetails("pe", { ...TABLE, peFromBand: NO_BAND }, SETTINGS, 2029, BAND)[1]).toEqual(["Target PE", "Override 35.0 / 38.7 / 42.4x"]);
    expect(methodDetails("mcapSales", { ...TABLE, mcapSalesFromBand: { bear: true, base: false, bull: true } }, SETTINGS, 2029, BAND)).toEqual([
      ["Formula", "FY29E revenue × Mcap / Sales ÷ shares"],
      ["Multiple", "Typed where entered, else the chart band over From 1 Dec 2023 · 3.0Y: 24.5 / 27.6 / 30.6x"],
      ["Discounted", "2 periods"],
    ]);
  });
});

describe("the Weighted average's words", () => {
  it("lists the shares and flags a rescale only when a weighted method has no value", () => {
    expect(weightMixText(TABLE)).toBe("Ratio 30% · Best fit line 15% · PE 50% · Mcap / Sales 5%");
    expect(weightsRescaled(TABLE, SETTINGS.weights)).toBe(false);
    // SBI: no PAT yet, so PE and Mcap / Sales drop out and Ratio / Best fit fill their shares.
    const sbi = { ...TABLE, averageShares: { ratio: 2 / 3, bestFit: 1 / 3, pe: null, mcapSales: null } } as TargetPriceTable;
    expect(weightMixText(sbi)).toBe("Ratio 66.7% · Best fit line 33.3%");
    expect(weightsRescaled(sbi, SETTINGS.weights)).toBe(true);
    // A method weighted 0% that has no value is not a rescale.
    expect(weightsRescaled(sbi, { ratio: 70, bestFit: 30, pe: 0, mcapSales: 0 })).toBe(false);
  });
});

describe("small helpers", () => {
  it("dayText and multipleSourceText", () => {
    expect([dayText(0), dayText(10), dayText(CUSTOM_AUM_DAYS)]).toEqual(["live", "10D-avg", "custom"]);
    expect(multipleSourceText({ bear: 1, base: 2, bull: 3 }, ALL_BAND, LEVELS, "3Y", "typed")).toBe("chart band −1.5 SD / −0.5 SD / +0.5 SD over 3Y: 1.0 / 2.0 / 3.0x");
  });
});
