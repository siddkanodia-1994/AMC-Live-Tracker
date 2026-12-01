// The settings AMC Analytics' Ratio / Regression / Predictor sections read
// from the saved defaults, and the AUMs and price they apply them to --
// apart from the components so the weekly report reproduces them exactly.

import { formatLongDate, fromRangeDate, rangeLabel, rangeMonths, subtractMonths, yearsBetween, type RangeOption } from "../aum/date-range";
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
  /** Why it starts there: the AMC's listing (share price starts after the AUM history) or the start of the data. */
  startsAt?: "listing" | "data";
}

export function fitHistoryWindow(entry: AmcStockCorrelationEntry | undefined): FitHistoryWindow | null {
  const aumFrom = entry?.aumHistory[0]?.date;
  const priceFrom = entry?.stockPriceSeries[0]?.date;
  const to = entry?.stockPriceSeries.at(-1)?.date;
  if (!aumFrom || !priceFrom || !to) return null;
  const from = aumFrom > priceFrom ? aumFrom : priceFrom;
  if (from > to) return null;
  return { from, to, years: yearsBetween(from, to), startsAt: priceFrom > aumFrom ? "listing" : "data" };
}

/**
 * Where a "From date" period really starts for this window: the date, or the
 * window's own start (listing / data start) when that is later.
 */
export function fromRangeStart(range: RangeOption, window: FitHistoryWindow | null | undefined): string | null {
  const date = fromRangeDate(range);
  if (!date) return null;
  return window && window.from > date ? window.from : date;
}

/** The "From date" button's text: "From 2 Jan 2023 · 3.9Y" (the start this window really uses, and its years). */
export function fromRangeLabel(range: RangeOption, window: FitHistoryWindow | null | undefined): string {
  const start = fromRangeStart(range, window);
  if (!start) return "From date";
  return window && start <= window.to ? `From ${formatLongDate(start)} · ${yearsBetween(start, window.to).toFixed(1)}Y` : `From ${formatLongDate(start)}`;
}

/** A period's short name for sentences ("its 3Y mean"): a "From date" period as its years ("3.9Y"). */
export function periodShortLabel(range: RangeOption, window: FitHistoryWindow | null | undefined): string {
  const start = fromRangeStart(range, window);
  if (start && window && start <= window.to) return `${yearsBetween(start, window.to).toFixed(1)}Y`;
  return rangeLabel(range);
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
  return { from, to, years: yearsBetween(from, to), startsAt: "data" };
}

/** "Only 3.9Y of data: showing all of it" when the period reaches back past the data (e.g. 4Y today). */
export function longerThanDataNote(range: RangeOption, window: FitHistoryWindow | null | undefined): string | null {
  const date = fromRangeDate(range);
  if (date) {
    if (!window || window.from <= date) return null;
    return window.startsAt === "listing"
      ? `Listed ${formatLongDate(window.from)}, after ${formatLongDate(date)}: starting at listing`
      : `Data starts ${formatLongDate(window.from)}: starting there`;
  }
  const months = rangeMonths(range);
  if (!window || months == null) return null;
  return window.from > subtractMonths(window.to, months) ? `Only ${window.years.toFixed(1)}Y of data: showing all of it` : null;
}

/** CMP: today's live price when there is one, else the last stored close. */
export function currentPriceOf(entry: AmcStockCorrelationEntry | undefined, livePriceInr: number | null | undefined): number | null {
  return livePriceInr ?? entry?.stockPriceSeries.at(-1)?.priceInr ?? null;
}
