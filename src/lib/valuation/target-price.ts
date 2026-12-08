// The AMC Analytics tab's Valuation Model "Target Price" table: Bear /
// Base / Bull share prices from four methods, plus their Average. Pure --
// every formula is the dashboard's existing one, called rather than copied:
//
//  - Ratio (as of today): the price ÷ N-day-avg equity AUM ratio's own
//    history over its own period (mean, population SD -- regression-engine's
//    ratio stats, the same ones Fortnightly's "fair value at mean" uses)
//    applied to today's AUM, picked separately (live or an M-day average).
//    With M = N it is exactly the ratio's own N-day average.
//  - Best fit line (as of today), one of two ways (bestFitBasis):
//    "bestFitModel" (the default since 2026-12-03): a price-on-AUM regression
//    line over its own period and moving average, read at Today's AUM
//    (whatIfStartingAum) -- the regression target -- × (1 + Base level × SD %)
//    for Base, and Bear / Bull = Base × (1 ∓ spread × SD %), SD % being the 1 SD of Share price ÷ that line (computeModelRatioLadder)
//    or a typed % per AMC. "modelSd": Share price ÷ Model bands (computeModelRatioLadder,
//    the Regression sub tab's Model Ratio Analysis maths) on the line fitted
//    over `modelSd`'s period and moving average -- AMC Analytics passes the
//    Target Price's shared Period and history AUM average (2026-12-01):
//    today's model value × (mean + k × SD).
//  - PE: Fortnightly's own computeValuationBlock -- FY28E PAT × target PE ÷
//    shares, discounted two periods ÷ ((1 + FY27 rate)(1 + FY26 rate)). A
//    typed PE is used as is; a blank one comes from the PE chart's band.
//  - Mcap / Sales: the identical block with FY28E revenue in place of PAT
//    and the Mcap / Sales multiples in place of the PEs; a blank multiple
//    comes from the Mcap / Sales chart's band.
//  - Bear / Base / Bull of every SD-based figure (Ratio, Best fit on either basis, the PE
//    and Mcap / Sales bands) sit at one shared setting: Base at `base` SD,
//    Bear and Bull `spread` SD either side (default Mean ±1 SD). The bands
//    are measured over the window the charts show (`bandRange`, capped at
//    the Ratio / Regression history's start; 3Y when not given).
//  - Average: weighted by method (default 35 / 10 / 50 / 5), per scenario,
//    over the methods with a value and a weight above 0 -- their weights are
//    scaled back up to 100%, as is a set that doesn't add up to 100.

import { computeRegressionResult, type ExtraLagDays } from "../amc-stock/regression-engine";
import { computeModelRatioLadder, modelRatioPrice } from "../amc-stock/model-ratio";
import { whatIfStartingAum } from "../amc-stock/aum-what-if";
import { computeValuationBlock, type ValuationInputs } from "./valuation-block";
import { trimToLastContinuousRun } from "../aum/series-math";
import { cappedRangeCutoff, filterByCutoff, type RangeOption } from "../aum/date-range";
import type { AumHistoryPoint, AmcStockPricePoint } from "../aum/history";
import { computeBands } from "./bands";
import {
  CUSTOM_AUM_DAYS,
  DEFAULT_BEST_FIT_BASIS,
  DEFAULT_VALUATION_SD_LEVELS,
  DEFAULT_VALUATION_WEIGHTS,
  isBestFitSdPct,
  sdLevelOffsets,
  type BestFitBasis,
  type ValuationSdLevels,
  type ValuationWeights,
} from "./valuation-settings";

// The window the Mcap / Sales default multiples' band is read over (the chart's default).
export const MCAP_SALES_BAND_RANGE: RangeOption = "3y";

export interface Scenario {
  bear: number | null;
  base: number | null;
  bull: number | null;
}

export type ScenarioKey = keyof Scenario;
export const SCENARIO_KEYS: ScenarioKey[] = ["bear", "base", "bull"];

export type ValuationMethodKey = "ratio" | "bestFit" | "pe" | "mcapSales";

/** The valuation inputs the PE and Mcap / Sales methods read (stored per AMC). */
export interface TargetPriceManual extends Omit<ValuationInputs, "patFy26aCr"> {
  revenueFy28eCr: number | null;
  targetMcapSalesBear: number | null;
  targetMcapSalesBase: number | null;
  targetMcapSalesBull: number | null;
}

export interface TargetPriceInputs {
  aumHistory: AumHistoryPoint[];
  stockPriceSeries: AmcStockPricePoint[];
  /** Ratio: the period and N-day avg AUM the mean and SD come from, and today's AUM (0 = live, −1 = custom). */
  ratioRange: RangeOption;
  ratioHistoryDays: number;
  ratioTodayDays: number;
  /** The typed AUM (₹ Cr) used when ratioTodayDays / bestFitAumDays is Custom. */
  ratioCustomAumCr?: number | null;
  bestFitCustomAumCr?: number | null;
  /** Best fit: the period and moving average the line is fitted on (lag from the saved Stock Correlation settings). */
  bestFitRange: RangeOption;
  bestFitMaDays: number;
  extraLagDays: number;
  bestFitAumDays: number;
  /** Best fit model: this AMC's typed SD % (the 1 SD move, in %); null / omitted = the auto SD of Share price ÷ Best fit. */
  bestFitSdPct?: number | null;
  /** Where Best fit's Bear / Base / Bull come from (Best fit model when omitted), and the line's period / MA for "modelSd" (else bestFitRange / bestFitMaDays). */
  bestFitBasis?: BestFitBasis;
  modelSd?: { range: RangeOption; maDays: number };
  manual: TargetPriceManual;
  /** Daily Mcap / Sales and TTM PE (the band charts' own points, provisional days included). */
  mcapSalesSeries: { date: string; value: number }[];
  peSeries?: { date: string; value: number }[];
  /** The window the PE / Mcap-Sales bands are measured over (the charts'), and where All starts. */
  bandRange?: RangeOption;
  bandAllFrom?: string | null;
  /** Where Bear / Base / Bull sit in SDs; Mean ±1 SD when omitted. */
  sdLevels?: ValuationSdLevels;
  /** Current share price -- live in market hours, else the last close. */
  cmpInr: number | null;
  /** The Average's weight (%) per method; the default 35 / 10 / 50 / 5 when omitted. */
  weights?: ValuationWeights;
}

export interface TargetPriceTable {
  methods: Record<ValuationMethodKey, Scenario>;
  average: Scenario;
  /** How many methods fed each Average cell. */
  averageCount: Record<ScenarioKey, number>;
  /** Each method's share of the Base Average after rescaling (null when it didn't count). */
  averageShares: Record<ValuationMethodKey, number | null>;
  upside: Record<ValuationMethodKey | "average", Scenario>;
  /** The AUMs used: the ratio's today's AUM and the AUM Best fit model reads its line at. */
  ratioAumCr: number | null;
  bestFitAumCr: number | null;
  bestFitBasis: BestFitBasis;
  /** What each fit was built from, for the method descriptions. */
  ratioFit: { sessions: number; mean: number; sd: number } | null;
  bestFitLine: { sessions: number; r2: number; slope: number } | null;
  /**
   * Best fit model: the regression target (the line at bestFitAumCr), the SD
   * used (a fraction, 0.0749 = 7.49%), the auto SD of Share price ÷ Best fit
   * over the fit window, and whether a typed SD % replaced it. Null on Model
   * SD or when there's no line / AUM. autoSd is filled whenever the line has
   * one, so the SD % box can show it on either basis.
   */
  bestFitSd: { target: number | null; sd: number | null; autoSd: number | null; typed: boolean } | null;
  /** Best fit on Model SD: the line's period and MA, and its Share price ÷ Model bands. */
  bestFitModel: { modelValue: number; mean: number; sd: number; range: RangeOption; maDays: number } | null;
  /** The PE and Mcap / Sales multiples actually used, which came from the band, and the bands. */
  peMultiples: Scenario;
  peFromBand: Record<ScenarioKey, boolean>;
  peBand: { mean: number; sd: number } | null;
  mcapSalesMultiples: Scenario;
  mcapSalesFromBand: Record<ScenarioKey, boolean>;
  mcapSalesBand: { mean: number; sd: number } | null;
  /** The SD setting used, and the bands' window (`capped`: All / longer than the Ratio-Regression history). */
  sdLevels: ValuationSdLevels;
  bandWindow: { range: RangeOption; capped: boolean };
}

const EMPTY: Scenario = { bear: null, base: null, bull: null };

function finiteOrNull(v: number | null | undefined): number | null {
  return v == null || !Number.isFinite(v) ? null : v;
}

/** Custom with nothing typed yet for this AMC starts from its 45-day average. */
export const CUSTOM_AUM_FALLBACK_DAYS = 45;

/** The AUM a Ratio / Best fit choice stands for: an N-day average, or the typed figure for Custom. */
function chosenAum(series: number[], days: number, customCr: number | null | undefined): number | null {
  if (days !== CUSTOM_AUM_DAYS) return whatIfStartingAum(series, days);
  return customCr != null && Number.isFinite(customCr) && customCr > 0 ? customCr : whatIfStartingAum(series, CUSTOM_AUM_FALLBACK_DAYS);
}

function mapScenario(s: Scenario, fn: (v: number) => number | null): Scenario {
  return { bear: s.bear == null ? null : fn(s.bear), base: s.base == null ? null : fn(s.base), bull: s.bull == null ? null : fn(s.bull) };
}

/** A PE / Mcap-Sales chart's band (sample SD) over the window the chart shows, exactly as the chart computes it. */
export function chartBand(
  series: { date: string; value: number }[],
  range: RangeOption = MCAP_SALES_BAND_RANGE,
  allFrom: string | null = null
): { mean: number; sd: number } | null {
  const rows = filterByCutoff(series, cappedRangeCutoff(series, range, allFrom).cutoff);
  const b = computeBands(rows.map((r) => r.value));
  return b ? { mean: b.mean, sd: b.sd } : null;
}

/** Typed multiples where given, else the band at each scenario's SD offset. */
function multiplesFrom(
  typed: Scenario,
  band: { mean: number; sd: number } | null,
  k: { bear: number; base: number; bull: number }
): { multiples: Scenario; fromBand: Record<ScenarioKey, boolean> } {
  const fromBand = { bear: typed.bear == null, base: typed.base == null, bull: typed.bull == null };
  const at = (key: ScenarioKey) => typed[key] ?? (band ? band.mean + k[key] * band.sd : null);
  return { multiples: { bear: at("bear"), base: at("base"), bull: at("bull") }, fromBand };
}

export function computeTargetPrices(input: TargetPriceInputs): TargetPriceTable {
  const sdLevels = input.sdLevels ?? DEFAULT_VALUATION_SD_LEVELS;
  const k = sdLevelOffsets(sdLevels);
  // Ratio: mean and SD of price ÷ N-day-avg AUM over the ratio's period
  // (same-day pairing, as Fortnightly's ratio), times today's AUM. At the
  // same M as N, whatIfStartingAum equals the regression's own unlagged
  // N-day average (priceAtMeanRatio ÷ mean) -- checked to float precision.
  const ratioFit = computeRegressionResult(input.aumHistory, input.stockPriceSeries, {
    maWindow: Math.max(1, input.ratioHistoryDays),
    extraLagDays: 0 as ExtraLagDays,
    range: input.ratioRange,
  });
  const ratioMean = ratioFit?.ratioMean ?? null;
  const ratioSd = ratioFit?.ratioStdDev ?? null;
  const aumSeries = trimToLastContinuousRun(input.aumHistory).map((d) => d.liveAumCr);
  const ratioAumCr = ratioFit ? chosenAum(aumSeries, input.ratioTodayDays, input.ratioCustomAumCr) : null;
  const ratio: Scenario =
    ratioMean !== null && ratioSd !== null && ratioAumCr !== null
      ? {
          bear: (ratioMean + k.bear * ratioSd) * ratioAumCr,
          base: (ratioMean + k.base * ratioSd) * ratioAumCr,
          bull: (ratioMean + k.bull * ratioSd) * ratioAumCr,
        }
      : EMPTY;

  // Best fit, both bases at the SD setting. "bestFitModel": Base is the line
  // read at Today's AUM (the regression target) × (1 + Base level × SD %),
  // Bear / Bull are Base × (1 ∓ spread × SD %), SD % the 1 SD of
  // Share price ÷ Best fit over the fit window, or this AMC's typed %; a
  // level that would take the price to 0 or below -- a large SD % at a wide
  // level, or a target at or below 0 (a down-sloping line read at a high
  // Custom AUM) -- shows blank (it drops out of the Average like a missing
  // value). "modelSd": the line on modelSd's
  // period / MA and its Share price ÷ Model bands -- today's model value ×
  // (mean + k × SD), as a Model Ratio Analysis.
  const bestFitBasis = input.bestFitBasis ?? DEFAULT_BEST_FIT_BASIS;
  const bestFitAumCr = chosenAum(aumSeries, input.bestFitAumDays, input.bestFitCustomAumCr);
  const modelSd = bestFitBasis === "modelSd" ? (input.modelSd ?? { range: input.bestFitRange, maDays: input.bestFitMaDays }) : null;
  const line = computeRegressionResult(input.aumHistory, input.stockPriceSeries, {
    maWindow: modelSd ? Math.max(1, modelSd.maDays) : input.bestFitMaDays,
    extraLagDays: input.extraLagDays as ExtraLagDays,
    range: modelSd ? modelSd.range : input.bestFitRange,
  });
  const ladder = computeModelRatioLadder(line);
  const autoSd = ladder ? ladder.stdDev : null;
  const typedSd = isBestFitSdPct(input.bestFitSdPct) ? input.bestFitSdPct / 100 : null;
  const target = line && bestFitAumCr !== null ? line.slope * bestFitAumCr + line.intercept : null;
  const sd = typedSd ?? autoSd;
  // Base = target × (1 + Base level × SD %); Bear / Bull = Base × (1 ∓ spread
  // × SD %) -- the spread is a % of Base, not of the target (2026-12-08), so
  // with Base at −0.5 SD and ±1 SD, Bear / Bull sit exactly ∓SD % from Base.
  const scaled = (from: number | null, kk: number): number | null => {
    if (from === null || sd === null) return null;
    const factor = 1 + kk * sd;
    const price = from * factor;
    return factor > 0 && price > 0 ? price : null;
  };
  const bestFitBase = scaled(target, k.base);
  const bestFit: Scenario = modelSd
    ? ladder
      ? { bear: modelRatioPrice(ladder, k.bear), base: modelRatioPrice(ladder, k.base), bull: modelRatioPrice(ladder, k.bull) }
      : EMPTY
    : { bear: scaled(bestFitBase, -sdLevels.spread), base: bestFitBase, bull: scaled(bestFitBase, sdLevels.spread) };

  // The PE and Mcap / Sales bands: the charts' window, capped at the Ratio / Regression history's start.
  const bandRange = input.bandRange ?? MCAP_SALES_BAND_RANGE;
  const bandAllFrom = input.bandAllFrom ?? null;
  const bandCapped = cappedRangeCutoff(input.mcapSalesSeries, bandRange, bandAllFrom).capped;

  // PE: Fortnightly's block, FY26-discounted stage; typed PEs, else the PE band.
  const m = input.manual;
  const peBand = chartBand(input.peSeries ?? [], bandRange, bandAllFrom);
  const pes = multiplesFrom({ bear: m.targetPeBear, base: m.targetPeBase, bull: m.targetPeBull }, peBand, k);
  const peBlock = computeValuationBlock(
    { ...nullManual(), ...m, targetPeBear: pes.multiples.bear, targetPeBase: pes.multiples.base, targetPeBull: pes.multiples.bull },
    input.cmpInr
  );
  const pe = peBlock.fy26DiscountedPriceInr;

  // Mcap / Sales: the same block, revenue for PAT and the multiples for PEs.
  const band = chartBand(input.mcapSalesSeries, bandRange, bandAllFrom);
  const { multiples, fromBand } = multiplesFrom(
    { bear: m.targetMcapSalesBear, base: m.targetMcapSalesBase, bull: m.targetMcapSalesBull },
    band,
    k
  );
  const msBlock = computeValuationBlock(
    {
      ...nullManual(),
      ...m,
      patFy28eCr: m.revenueFy28eCr,
      targetPeBear: multiples.bear,
      targetPeBase: multiples.base,
      targetPeBull: multiples.bull,
    },
    input.cmpInr
  );
  const mcapSales = msBlock.fy26DiscountedPriceInr;

  const methods: Record<ValuationMethodKey, Scenario> = {
    ratio: mapScenario(ratio, finiteOrNull),
    bestFit: mapScenario(bestFit, finiteOrNull),
    pe: mapScenario(pe, finiteOrNull),
    mcapSales: mapScenario(mcapSales, finiteOrNull),
  };

  const weights = input.weights ?? DEFAULT_VALUATION_WEIGHTS;
  const methodKeys = Object.keys(methods) as ValuationMethodKey[];
  const counted = (key: ScenarioKey) => methodKeys.filter((m) => methods[m][key] !== null && weights[m] > 0);
  const average = { ...EMPTY };
  const averageCount = { bear: 0, base: 0, bull: 0 };
  for (const key of SCENARIO_KEYS) {
    const used = counted(key);
    const total = used.reduce((a, m) => a + weights[m], 0);
    averageCount[key] = used.length;
    average[key] = total > 0 ? used.reduce((a, m) => a + methods[m][key]! * weights[m], 0) / total : null;
  }
  const baseUsed = counted("base");
  const baseTotal = baseUsed.reduce((a, m) => a + weights[m], 0);
  const averageShares = Object.fromEntries(
    methodKeys.map((m) => [m, baseUsed.includes(m) && baseTotal > 0 ? weights[m] / baseTotal : null])
  ) as Record<ValuationMethodKey, number | null>;

  const cmp = input.cmpInr;
  const up = (s: Scenario) => mapScenario(s, (v) => (cmp === null || cmp === 0 ? null : v / cmp - 1));
  return {
    methods,
    average,
    averageCount,
    averageShares,
    upside: {
      ratio: up(methods.ratio),
      bestFit: up(methods.bestFit),
      pe: up(methods.pe),
      mcapSales: up(methods.mcapSales),
      average: up(average),
    },
    ratioAumCr: finiteOrNull(ratioAumCr),
    bestFitAumCr: finiteOrNull(bestFitAumCr),
    bestFitBasis,
    ratioFit: ratioFit && ratioMean !== null && ratioSd !== null ? { sessions: ratioFit.n, mean: ratioMean, sd: ratioSd } : null,
    bestFitLine: line ? { sessions: line.n, r2: line.r2, slope: line.slope } : null,
    bestFitSd: line ? { target: modelSd ? null : finiteOrNull(target), sd: modelSd ? null : sd, autoSd, typed: !modelSd && typedSd !== null } : null,
    bestFitModel:
      ladder && modelSd ? { modelValue: ladder.modelValue, mean: ladder.meanRatio, sd: ladder.stdDev, range: modelSd.range, maDays: modelSd.maDays } : null,
    peMultiples: pes.multiples,
    peFromBand: pes.fromBand,
    peBand,
    mcapSalesMultiples: multiples,
    mcapSalesFromBand: fromBand,
    mcapSalesBand: band,
    sdLevels,
    bandWindow: { range: bandRange, capped: bandCapped },
  };
}

// computeValuationBlock's inputs with nothing entered; callers spread theirs over it.
function nullManual(): ValuationInputs {
  return {
    patFy26aCr: null,
    patFy28eCr: null,
    targetPeBear: null,
    targetPeBase: null,
    targetPeBull: null,
    noOfSharesCr: null,
    discountRateFy27Pct: null,
    discountRateFy26Pct: null,
  };
}
