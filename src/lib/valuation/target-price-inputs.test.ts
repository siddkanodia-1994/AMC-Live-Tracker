import { describe, expect, it } from "vitest";
import type { StockCorrelationDefaults } from "../amc-stock/correlation-defaults";
import type { AmcStockCorrelationEntry } from "../amc-stock/correlation-summary";
import { buildTargetPriceInputs, resolveValuationSettings } from "./target-price-inputs";
import { DEFAULT_BEST_FIT_AUM_DAYS, DEFAULT_VALUATION_RATIO_DAYS, DEFAULT_VALUATION_SD_LEVELS, DEFAULT_VALUATION_WEIGHTS, DEFAULT_BEST_FIT_BASIS } from "./valuation-settings";

const SAVED = {
  valuationRatioRange: "1y",
  valuationRatioHistoryDays: 10,
  valuationRatioDays: 0,
  bestFitRange: "2y",
  bestFitMaDays: 20,
  bestFitAumDays: 5,
  bestFitAumPct: 15,
  valuationRatioCustomAum: { "hdfc-mutual-fund": 500000 },
  bestFitCustomAum: {},
  valuationWeights: { ratio: 30, bestFit: 15, pe: 50, mcapSales: 5 },
  valuationSdLevels: { base: -0.5, spread: 1 },
  fitRange: "2y",
  fitMaDays: 15,
  valuationBestFitBasis: "modelSd",
  valuationBestFitSdPctByAmc: { "hdfc-mutual-fund": 8.5 },
  extraLagDays: 0,
} as unknown as StockCorrelationDefaults;

const ENTRY = {
  slug: "hdfc-mutual-fund",
  aumHistory: [{ date: "2026-11-26", liveAumCr: 100, reportedAumCr: null, reportPeriod: "" }],
  stockPriceSeries: [
    { date: "2026-11-26", priceInr: 100 },
    { date: "2026-11-27", priceInr: 110 },
  ],
} as unknown as AmcStockCorrelationEntry;

describe("resolveValuationSettings", () => {
  it("falls back to the built-in defaults with nothing saved", () => {
    const s = resolveValuationSettings(undefined);
    expect(s).toEqual({
      ratioRange: "3y",
      ratioHistoryDays: DEFAULT_VALUATION_RATIO_DAYS,
      ratioTodayDays: DEFAULT_VALUATION_RATIO_DAYS,
      bestFitRange: "3y",
      bestFitMaDays: DEFAULT_VALUATION_RATIO_DAYS,
      bestFitAumDays: DEFAULT_BEST_FIT_AUM_DAYS,
      bestFitSdPctByAmc: {},
      ratioCustomAum: {},
      bestFitCustomAum: {},
      weights: DEFAULT_VALUATION_WEIGHTS,
      weightsByAmc: {},
      sdLevels: DEFAULT_VALUATION_SD_LEVELS,
      sdLevelsByAmc: {},
      bestFitBasis: DEFAULT_BEST_FIT_BASIS,
    });
  });

  it("uses the saved settings, and unsaved picks over them", () => {
    const s = resolveValuationSettings(SAVED, { ratioTodayDays: 45, bestFitCustomAum: { "uti-mutual-fund": 90000 } });
    expect(s.ratioRange).toBe("1y");
    expect(s.ratioHistoryDays).toBe(10);
    expect(s.ratioTodayDays).toBe(45);
    expect(s.ratioCustomAum).toEqual({ "hdfc-mutual-fund": 500000 });
    expect(s.weights).toEqual({ ratio: 30, bestFit: 15, pe: 50, mcapSales: 5 });
    expect(s.sdLevels).toEqual({ base: -0.5, spread: 1 });
  });
});

describe("resolveValuationSettings · Ratio and Best fit share one set (2026-12-01)", () => {
  it("Best fit's Period, AUM average, today's AUM and Custom AUM follow the Ratio's, whatever was stored", () => {
    // Stored apart (SAVED: Best fit 2Y / 20D / 5D, none typed); picks for Best fit are ignored too.
    const s = resolveValuationSettings(SAVED, { ratioTodayDays: 45, bestFitMaDays: 30, bestFitCustomAum: { "uti-mutual-fund": 90000 } });
    expect(s.bestFitRange).toBe("1y");
    expect(s.bestFitMaDays).toBe(10);
    expect(s.bestFitAumDays).toBe(45);
    expect(s.bestFitCustomAum).toEqual({ "hdfc-mutual-fund": 500000 });
    // A pick of the shared Period moves both.
    const p = resolveValuationSettings(SAVED, { ratioRange: "from:2023-12-01" });
    expect([p.ratioRange, p.bestFitRange]).toEqual(["from:2023-12-01", "from:2023-12-01"]);
    // The typed SD % and the basis stay Best fit's own.
    expect(s.bestFitSdPctByAmc).toEqual({ "hdfc-mutual-fund": 8.5 });
    expect(s.bestFitBasis).toBe("modelSd");
  });
});

describe("resolveValuationSettings · Best fit model (2026-12-03)", () => {
  it("is the built-in basis, and a pick of the SD % map replaces the saved one whole (so clearing one goes back to auto)", () => {
    expect(DEFAULT_BEST_FIT_BASIS).toBe("bestFitModel");
    expect(resolveValuationSettings(undefined).bestFitBasis).toBe("bestFitModel");
    expect(resolveValuationSettings(SAVED, { bestFitSdPctByAmc: {} }).bestFitSdPctByAmc).toEqual({});
    expect(resolveValuationSettings(SAVED, { bestFitSdPctByAmc: { "uti-mutual-fund": 12 } }).bestFitSdPctByAmc).toEqual({ "uti-mutual-fund": 12 });
  });
});

describe("buildTargetPriceInputs", () => {
  it("passes the settings through, splits the PE and Mcap/Sales points, and sets the band window", () => {
    const settings = resolveValuationSettings(SAVED);
    const manual = { noOfSharesCr: 1 } as never;
    const inputs = buildTargetPriceInputs({
      entry: ENTRY,
      defaults: SAVED,
      settings,
      manual,
      valuationPoints: [
        { date: "2026-11-25", pe: 30, mcapToSales: null },
        { date: "2026-11-26", pe: 31, mcapToSales: 20 },
      ],
      cmpInr: 110,
    });
    expect(buildTargetPriceInputs({ entry: ENTRY, defaults: SAVED, settings, manual, valuationPoints: [], cmpInr: 110, bandRange: "4y" }).bandRange).toBe("4y");
    expect(inputs.ratioCustomAumCr).toBe(500000);
    expect(inputs.bestFitCustomAumCr).toBe(500000);
    expect(inputs.ratioRange).toBe("1y");
    expect(inputs.bestFitSdPct).toBe(8.5);
    expect(buildTargetPriceInputs({ entry: { ...ENTRY, slug: "uti-mutual-fund" } as never, defaults: SAVED, settings, manual, valuationPoints: [], cmpInr: 110 }).bestFitSdPct).toBeNull();
    expect(inputs.bestFitBasis).toBe("modelSd");
    // Model SD's line: the shared Period and history AUM average, not the Regression tab's saved view (2y / 15).
    expect(inputs.modelSd).toEqual({ range: "1y", maDays: 10 });
    // PE comes from AMC Analytics' own overrides (none here -> the band), never the Fortnightly PEs in `manual`.
    expect(inputs.manual).toEqual({ ...(manual as object), targetPeBear: null, targetPeBase: null, targetPeBull: null });
    expect(inputs.mcapSalesSeries).toEqual([{ date: "2026-11-26", value: 20 }]);
    expect(inputs.peSeries?.map((p) => p.date)).toEqual(["2026-11-25", "2026-11-26"]);
    expect(inputs.sdLevels).toEqual({ base: -0.5, spread: 1 });
    // Without the tab's chart window (the weekly report): the saved Ratio / Regression period.
    expect(inputs.bandRange).toBe("2y");
    expect(inputs.bandAllFrom).toBe("2026-11-26");
    expect(inputs.cmpInr).toBe(110);
    expect(inputs.weights).toEqual(SAVED.valuationWeights);
  });
});

describe("buildTargetPriceInputs · PE overrides", () => {
  it("uses AMC Analytics' overrides for PE and ignores the Fortnightly tab's typed PEs", () => {
    const settings = resolveValuationSettings(SAVED);
    const manual = { noOfSharesCr: 1, targetPeBear: 35, targetPeBase: 40, targetPeBull: 45 } as never;
    const inputs = buildTargetPriceInputs({ entry: ENTRY, defaults: SAVED, settings, manual, valuationPoints: [], cmpInr: 110, peOverride: { bear: null, base: 38, bull: null } });
    expect(inputs.manual).toMatchObject({ noOfSharesCr: 1, targetPeBear: null, targetPeBase: 38, targetPeBull: null });
  });
});

describe("SD levels per AMC", () => {
  it("an AMC with its own levels uses them; the others follow the default", () => {
    const defaults = { ...(SAVED as object), valuationSdLevels: { base: 0, spread: 1 }, valuationSdLevelsByAmc: { "hdfc-mutual-fund": { base: -1, spread: 1 } } } as unknown as StockCorrelationDefaults;
    const settings = resolveValuationSettings(defaults);
    const hdfc = buildTargetPriceInputs({ entry: ENTRY, defaults, settings, manual: {} as never, valuationPoints: [], cmpInr: 110 });
    expect(hdfc.sdLevels).toEqual({ base: -1, spread: 1 });
    const other = buildTargetPriceInputs({ entry: { ...ENTRY, slug: "sbi-mutual-fund" } as never, defaults, settings, manual: {} as never, valuationPoints: [], cmpInr: 110 });
    expect(other.sdLevels).toEqual({ base: 0, spread: 1 });
  });
});

describe("Weights per AMC", () => {
  it("an AMC with its own weights uses them; the others follow the default", () => {
    const own = { ratio: 20, bestFit: 0, pe: 70, mcapSales: 10 };
    const defaults = { ...(SAVED as object), valuationWeightsByAmc: { "hdfc-mutual-fund": own } } as unknown as StockCorrelationDefaults;
    const settings = resolveValuationSettings(defaults);
    expect(settings.weightsByAmc).toEqual({ "hdfc-mutual-fund": own });
    const hdfc = buildTargetPriceInputs({ entry: ENTRY, defaults, settings, manual: {} as never, valuationPoints: [], cmpInr: 110 });
    expect(hdfc.weights).toEqual(own);
    const other = buildTargetPriceInputs({ entry: { ...ENTRY, slug: "sbi-mutual-fund" } as never, defaults, settings, manual: {} as never, valuationPoints: [], cmpInr: 110 });
    expect(other.weights).toEqual(SAVED.valuationWeights);
  });
  it("unsaved picks win over the saved map, and older saved rows have none", () => {
    expect(resolveValuationSettings(SAVED).weightsByAmc).toEqual({});
    const picked = { "sbi-mutual-fund": { ratio: 50, bestFit: 0, pe: 50, mcapSales: 0 } };
    expect(resolveValuationSettings(SAVED, { weightsByAmc: picked }).weightsByAmc).toBe(picked);
  });
});
