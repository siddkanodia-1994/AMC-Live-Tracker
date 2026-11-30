// The settings AMC Analytics' Ratio / Regression / Predictor sections read
// from the saved defaults, and the AUMs and price they apply them to --
// apart from the components so the weekly report reproduces them exactly.

import { RANGE_OPTIONS, subtractMonths, type RangeOption } from "../aum/date-range";
import { trimToLastContinuousRun } from "../aum/series-math";
import { DEFAULT_WHAT_IF_AUM_DAYS, whatIfStartingAum } from "./aum-what-if";
import type { StockCorrelationDefaults } from "./correlation-defaults";
import type { AmcStockCorrelationEntry } from "./correlation-summary";
import type { ExtraLagDays, RegressionConfig } from "./regression-engine";

/** Ratio / Regression's saved view (fit* keys), as the sections open on it. */
export interface SavedFitView {
  range: RangeOption;
  maDays: number;
  aumOnlyAveraging: boolean;
  levelsCorrelation: boolean;
}

export function savedFitView(defaults: StockCorrelationDefaults | undefined): SavedFitView {
  return {
    range: defaults?.fitRange ?? "3y",
    maDays: defaults?.fitMaDays ?? 1,
    aumOnlyAveraging: defaults?.fitAumOnlyAveraging ?? false,
    levelsCorrelation: defaults?.fitLevelsCorrelation ?? false,
  };
}

/** The regression the Predictors fit: the shared Stock Correlation range / MA / lag. */
export function savedRegressionConfig(defaults: StockCorrelationDefaults): RegressionConfig {
  return { maWindow: defaults.maDays, extraLagDays: defaults.extraLagDays as ExtraLagDays, range: defaults.range };
}

function dailyAum(entry: AmcStockCorrelationEntry): number[] {
  return trimToLastContinuousRun(entry.aumHistory).map((d) => d.liveAumCr);
}

/** AUM Predictor's starting AUM: the saved N-day average (the what-if days setting). */
export function whatIfDaysOf(defaults: StockCorrelationDefaults): number {
  return defaults.whatIfAumDays ?? DEFAULT_WHAT_IF_AUM_DAYS;
}

export function predictorStartAum(entry: AmcStockCorrelationEntry, whatIfDays: number): number | null {
  return whatIfStartingAum(dailyAum(entry), whatIfDays);
}

/** The AUM a saved default typed for this AMC, if any. */
export function savedPredictorInput(entry: AmcStockCorrelationEntry, defaults: StockCorrelationDefaults): number | null {
  return defaults.aumInputs?.[entry.slug] ?? null;
}

/** Live Predictor's AUM: today's live snapshot when there is one, else the latest stored day. */
export function liveFairValueAum(entry: AmcStockCorrelationEntry, liveAumCr: number | null): number | null {
  return liveAumCr ?? whatIfStartingAum(dailyAum(entry), 0);
}

/**
 * Ratio / Regression's whole history ("All"): from the first day with both an
 * AUM and a share price to the latest price, and its length in years. AUM
 * history starts 2 Jan 2023; AMCs listed later start at listing. The
 * Valuation Model's PE / Mcap-Sales charts use the same start on All.
 */
export interface FitHistoryWindow {
  from: string;
  to: string;
  years: number;
}

export function fitHistoryWindow(entry: AmcStockCorrelationEntry | undefined): FitHistoryWindow | null {
  const aumFrom = entry?.aumHistory[0]?.date;
  const priceFrom = entry?.stockPriceSeries[0]?.date;
  const to = entry?.stockPriceSeries.at(-1)?.date;
  if (!aumFrom || !priceFrom || !to) return null;
  const from = aumFrom > priceFrom ? aumFrom : priceFrom;
  if (from > to) return null;
  return { from, to, years: (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 / 365.25 };
}

/** "All · 3.9Y" when the window is known, else "All". */
export function allRangeLabel(window: FitHistoryWindow | null | undefined): string {
  return window ? `All · ${window.years.toFixed(1)}Y` : "All";
}

/**
 * The dashboard's daily AUM history (2 Jan 2023 → latest), the same for every
 * AMC: the Industry SIP chart's All, so it lines up with Ratio / Regression.
 */
export function aumHistoryWindow(entry: AmcStockCorrelationEntry | undefined): FitHistoryWindow | null {
  const from = entry?.aumHistory[0]?.date;
  const to = entry?.aumHistory.at(-1)?.date;
  if (!from || !to || from > to) return null;
  return { from, to, years: (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 / 365.25 };
}

/** "Only 3.9Y of data: showing all of it" when the period reaches back past the data (e.g. 4Y today). */
export function longerThanDataNote(range: RangeOption, window: FitHistoryWindow | null | undefined): string | null {
  const months = RANGE_OPTIONS.find((o) => o.value === range)?.months;
  if (!window || months == null) return null;
  return window.from > subtractMonths(window.to, months) ? `Only ${window.years.toFixed(1)}Y of data: showing all of it` : null;
}

/** CMP: today's live price when there is one, else the last stored close. */
export function currentPriceOf(entry: AmcStockCorrelationEntry | undefined, livePriceInr: number | null | undefined): number | null {
  return livePriceInr ?? entry?.stockPriceSeries.at(-1)?.priceInr ?? null;
}
