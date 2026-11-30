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
  DEFAULT_BEST_FIT_AUM_DAYS,
  DEFAULT_BEST_FIT_AUM_PCT,
  DEFAULT_BEST_FIT_BASIS,
  DEFAULT_VALUATION_RATIO_DAYS,
  DEFAULT_VALUATION_SD_LEVELS,
  DEFAULT_VALUATION_WEIGHTS,
  type BestFitBasis,
  sdLevelsForAmc,
  type ValuationSdLevels,
  type ValuationSdLevelsByAmc,
  type ValuationWeights,
} from "./valuation-settings";

export interface ValuationSettings {
  ratioRange: RangeOption;
  ratioHistoryDays: number;
  ratioTodayDays: number;
  bestFitRange: RangeOption;
  bestFitMaDays: number;
  bestFitAumDays: number;
  bestFitAumPct: number;
  /** Where Best fit's Bear / Bull come from: AUM −/+ % (as always) or the Regression tab's Model SD bands. */
  bestFitBasis: BestFitBasis;
  /** Each AMC's typed AUM (₹ Cr) for the Custom choice. */
  ratioCustomAum: Record<string, number>;
  bestFitCustomAum: Record<string, number>;
  /** The Average's weight (%) per method, shared like the rest. */
  weights: ValuationWeights;
  /** Where Bear / Base / Bull sit in SDs: the shared default for every SD-based method ... */
  sdLevels: ValuationSdLevels;
  /** ... and the AMCs that have their own (slug → levels). */
  sdLevelsByAmc: ValuationSdLevelsByAmc;
}

/** The settings the Valuation Model uses: unsaved picks over the saved defaults over the built-in ones. */
export function resolveValuationSettings(defaults: StockCorrelationDefaults | undefined, local: Partial<ValuationSettings> = {}): ValuationSettings {
  return {
    ratioRange: local.ratioRange ?? defaults?.valuationRatioRange ?? "3y",
    ratioHistoryDays: local.ratioHistoryDays ?? defaults?.valuationRatioHistoryDays ?? DEFAULT_VALUATION_RATIO_DAYS,
    ratioTodayDays: local.ratioTodayDays ?? defaults?.valuationRatioDays ?? DEFAULT_VALUATION_RATIO_DAYS,
    bestFitRange: local.bestFitRange ?? defaults?.bestFitRange ?? "3y",
    bestFitMaDays: local.bestFitMaDays ?? defaults?.bestFitMaDays ?? DEFAULT_VALUATION_RATIO_DAYS,
    bestFitAumDays: local.bestFitAumDays ?? defaults?.bestFitAumDays ?? DEFAULT_BEST_FIT_AUM_DAYS,
    bestFitAumPct: local.bestFitAumPct ?? defaults?.bestFitAumPct ?? DEFAULT_BEST_FIT_AUM_PCT,
    ratioCustomAum: { ...defaults?.valuationRatioCustomAum, ...local.ratioCustomAum },
    bestFitCustomAum: { ...defaults?.bestFitCustomAum, ...local.bestFitCustomAum },
    weights: local.weights ?? defaults?.valuationWeights ?? DEFAULT_VALUATION_WEIGHTS,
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
  modelSd,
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
   * The Regression sub tab's period and moving average (its toolbar, live
   * in AMC Analytics), for Best fit on Model SD. Omitted (the weekly
   * report), its saved view.
   */
  modelSd?: { range: RangeOption; maDays: number };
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
    bestFitAumPct: settings.bestFitAumPct,
    bestFitBasis: settings.bestFitBasis,
    modelSd: modelSd ?? { range: fitView.range, maDays: fitView.maDays },
    manual: { ...manual, targetPeBear: peOverride?.bear ?? null, targetPeBase: peOverride?.base ?? null, targetPeBull: peOverride?.bull ?? null },
    mcapSalesSeries: points.flatMap((p) => (p.mcapToSales === null ? [] : [{ date: p.date, value: p.mcapToSales }])),
    peSeries: points.flatMap((p) => (p.pe === null ? [] : [{ date: p.date, value: p.pe }])),
    bandRange: bandRange ?? fitView.range,
    bandAllFrom: fitHistoryWindow(entry)?.from ?? null,
    sdLevels: sdLevelsForAmc(settings.sdLevels, settings.sdLevelsByAmc, entry.slug),
    cmpInr,
    weights: settings.weights,
  };
}
