// The AMC Analytics Valuation Model's settings and Target Price inputs, apart
// from the component so the weekly report builds the exact same table.

import type { StockCorrelationDefaults } from "../amc-stock/correlation-defaults";
import type { AmcStockCorrelationEntry } from "../amc-stock/correlation-summary";
import { fitHistoryWindow, savedFitView } from "../amc-stock/fit-section-inputs";
import type { RangeOption } from "../aum/date-range";
import type { PeOverride } from "./pe-overrides";
import { withLiveValuationPoint } from "./provisional";
import type { TargetPriceInputs, TargetPriceManual } from "./target-price";
import {
  DEFAULT_BEST_FIT_BASIS,
  DEFAULT_VALUATION_RATIO_DAYS,
  DEFAULT_VALUATION_SD_LEVELS,
  DEFAULT_VALUATION_WEIGHTS,
  type BestFitBasis,
  type BestFitSdPctByAmc,
  sdLevelsForAmc,
  type ValuationSdLevels,
  type ValuationSdLevelsByAmc,
  type ValuationWeights,
  type ValuationWeightsByAmc,
  weightsForAmc,
} from "./valuation-settings";

export interface ValuationSettings {
  ratioRange: RangeOption;
  ratioHistoryDays: number;
  ratioTodayDays: number;
  bestFitRange: RangeOption;
  bestFitMaDays: number;
  bestFitAumDays: number;
  /** Where Best fit's Bear / Base / Bull come from: Best fit model (line × SD %) or the Regression tab's Model SD bands. */
  bestFitBasis: BestFitBasis;
  /** Best fit model: each AMC's typed SD % (slug → %); the rest use the auto SD. The whole map, like sdLevelsByAmc. */
  bestFitSdPctByAmc: BestFitSdPctByAmc;
  /** Each AMC's typed AUM (₹ Cr) for the Custom choice. */
  ratioCustomAum: Record<string, number>;
  bestFitCustomAum: Record<string, number>;
  /** The Average's weight (%) per method: the shared default ... */
  weights: ValuationWeights;
  /** ... and the AMCs that have their own (slug → weights). */
  weightsByAmc: ValuationWeightsByAmc;
  /** Where Bear / Base / Bull sit in SDs: the shared default for every SD-based method ... */
  sdLevels: ValuationSdLevels;
  /** ... and the AMCs that have their own (slug → levels). */
  sdLevelsByAmc: ValuationSdLevelsByAmc;
}

/**
 * The settings the Valuation Model uses: unsaved picks over the saved
 * defaults over the built-in ones. Since 2026-12-01 Ratio and Best fit share
 * one Period, history AUM average, today's AUM and Custom AUM: the Best fit
 * fields always equal the Ratio's (they stay in the type, and in what Save
 * writes, so the stored settings keep both).
 */
export function resolveValuationSettings(defaults: StockCorrelationDefaults | undefined, local: Partial<ValuationSettings> = {}): ValuationSettings {
  const ratioRange = local.ratioRange ?? defaults?.valuationRatioRange ?? "3y";
  const ratioHistoryDays = local.ratioHistoryDays ?? defaults?.valuationRatioHistoryDays ?? DEFAULT_VALUATION_RATIO_DAYS;
  const ratioTodayDays = local.ratioTodayDays ?? defaults?.valuationRatioDays ?? DEFAULT_VALUATION_RATIO_DAYS;
  const ratioCustomAum = { ...defaults?.valuationRatioCustomAum, ...local.ratioCustomAum };
  return {
    ratioRange,
    ratioHistoryDays,
    ratioTodayDays,
    bestFitRange: ratioRange,
    bestFitMaDays: ratioHistoryDays,
    bestFitAumDays: ratioTodayDays,
    bestFitSdPctByAmc: local.bestFitSdPctByAmc ?? defaults?.valuationBestFitSdPctByAmc ?? {},
    ratioCustomAum,
    bestFitCustomAum: ratioCustomAum,
    weights: local.weights ?? defaults?.valuationWeights ?? DEFAULT_VALUATION_WEIGHTS,
    weightsByAmc: local.weightsByAmc ?? defaults?.valuationWeightsByAmc ?? {},
    sdLevels: local.sdLevels ?? defaults?.valuationSdLevels ?? DEFAULT_VALUATION_SD_LEVELS,
    sdLevelsByAmc: local.sdLevelsByAmc ?? defaults?.valuationSdLevelsByAmc ?? {},
    bestFitBasis: local.bestFitBasis ?? defaults?.valuationBestFitBasis ?? DEFAULT_BEST_FIT_BASIS,
  };
}

/** The Valuation Model's PE / Mcap-Sales series point (from /api/amc-valuation). */
export interface ValuationSeriesPoint {
  date: string;
  pe: number | null;
  mcapToSales: number | null;
  provisional?: boolean;
}

/** Everything computeTargetPrices needs, assembled exactly as the Valuation Model does. */
export function buildTargetPriceInputs({
  entry,
  defaults,
  settings,
  manual,
  valuationPoints,
  cmpInr,
  bandRange,
  peOverride,
}: {
  entry: AmcStockCorrelationEntry;
  defaults: StockCorrelationDefaults;
  settings: ValuationSettings;
  /** The stored inputs with the target year's PAT and revenue (manualForTargetYear). */
  manual: TargetPriceManual;
  valuationPoints: ValuationSeriesPoint[];
  cmpInr: number | null;
  /**
   * The window the PE / Mcap-Sales charts show (AMC Analytics passes its
   * Valuation range). Omitted (the weekly report), the saved Ratio /
   * Regression period, which the charts open on.
   */
  bandRange?: RangeOption;
  /**
   * AMC Analytics' own PE multiples for this AMC (pe-overrides.ts). The PE
   * row uses these, else the PE band at the SD setting -- never the
   * Fortnightly tab's typed PEs in `manual`.
   */
  peOverride?: PeOverride | null;
}): TargetPriceInputs {
  const fitView = savedFitView(defaults);
  const points = withLiveValuationPoint(valuationPoints, entry.stockPriceSeries.at(-1), entry.stockPriceSeries);
  return {
    aumHistory: entry.aumHistory,
    stockPriceSeries: entry.stockPriceSeries,
    ratioRange: settings.ratioRange,
    ratioHistoryDays: settings.ratioHistoryDays,
    ratioTodayDays: settings.ratioTodayDays,
    ratioCustomAumCr: settings.ratioCustomAum[entry.slug] ?? null,
    bestFitCustomAumCr: settings.bestFitCustomAum[entry.slug] ?? null,
    bestFitRange: settings.bestFitRange,
    bestFitMaDays: settings.bestFitMaDays,
    extraLagDays: defaults.extraLagDays,
    bestFitAumDays: settings.bestFitAumDays,
    bestFitSdPct: settings.bestFitSdPctByAmc[entry.slug] ?? null,
    bestFitBasis: settings.bestFitBasis,
    // Best fit on Model SD fits its line on the shared Period and history AUM
    // average (2026-12-01), no longer on the Regression sub tab's own ones.
    modelSd: { range: settings.bestFitRange, maDays: settings.bestFitMaDays },
    manual: { ...manual, targetPeBear: peOverride?.bear ?? null, targetPeBase: peOverride?.base ?? null, targetPeBull: peOverride?.bull ?? null },
    mcapSalesSeries: points.flatMap((p) => (p.mcapToSales === null ? [] : [{ date: p.date, value: p.mcapToSales }])),
    peSeries: points.flatMap((p) => (p.pe === null ? [] : [{ date: p.date, value: p.pe }])),
    bandRange: bandRange ?? fitView.range,
    bandAllFrom: fitHistoryWindow(entry)?.from ?? null,
    sdLevels: sdLevelsForAmc(settings.sdLevels, settings.sdLevelsByAmc, entry.slug),
    cmpInr,
    weights: weightsForAmc(settings.weights, settings.weightsByAmc, entry.slug),
  };
}
