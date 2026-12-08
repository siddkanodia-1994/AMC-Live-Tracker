// The Ratio / Regression model, computed once per settings change and shared
// by the Ratio, Regression, AUM Predictor and Valuation Model sections.
import type { Joined } from "./data";
import {
  corr,
  durbinWatson,
  mean,
  movingAvg,
  neweyWestT,
  nwLags,
  ols,
  pctChanges,
  rangeStart,
  sd,
  type Range,
} from "./stats";

export interface FitSettings {
  range: Range;
  /** Custom start (YYYY-MM-DD); overrides range. Valuation Model only. */
  from?: string | null;
  ma: number;
  aumOnly: boolean;
  /** How the correlation tiles measure co-movement. The fair-value line is always fitted on levels. */
  corr: CorrMode;
}

/**
 * levels  = price vs AUM MA, raw values (trend-driven)
 * daily   = day-to-day % change of the n-day average price vs the n-day average AUM (both smoothed;
 *           equivalent to rolling n-day % changes). Daily observations only.
 */
export type CorrMode = "levels" | "daily";
export const CORR_MODES: { v: CorrMode; l: string }[] = [
  { v: "levels", l: "Levels" },
  { v: "daily", l: "Daily % chg" },
];

/** Accept settings saved before the correlation mode existed ({ levels: boolean }). */
export function normalizeFit(s: Partial<FitSettings> & { levels?: boolean }): FitSettings {
  const corr: CorrMode = s.corr && CORR_MODES.some((m) => m.v === s.corr) ? s.corr : DEFAULT_FIT.corr;
  return { range: s.range ?? DEFAULT_FIT.range, ma: s.ma ?? DEFAULT_FIT.ma, aumOnly: s.aumOnly ?? DEFAULT_FIT.aumOnly, corr };
}

export const DEFAULT_FIT: FitSettings = { range: "3Y", ma: 30, aumOnly: true, corr: "daily" };

export interface FitRow {
  d: string;
  price: number;
  aumMa: number;
  ratioPrice: number; // price used in the ratio (raw, or averaged when AUM-only is off)
  ratio: number;
  model: number;
  modelRatio: number;
}

export interface Fit {
  rows: FitRow[];
  n: number;
  start: string;
  end: string;
  // ratio
  ratioMean: number;
  ratioSd: number;
  ratioNow: number;
  ratioZ: number;
  aumMaNow: number;
  ratioFair: number;
  // regression (levels)
  a: number;
  b: number;
  rLevels: number;
  r2Levels: number;
  corrN: number; // observations behind r (sessions or daily changes)
  ma: number; // averaging days used
  modelNow: number;
  // fit tiles (levels or % chg per settings)
  r: number;
  r2: number;
  nwT: number;
  lags: number;
  dw: number;
  aumMin: number;
  aumMax: number;
  holdoutN: number;
  holdoutModelErr: number;
  holdoutNaiveErr: number;
  // close ÷ model
  mrMean: number;
  mrSd: number;
  mrNow: number;
  mrZ: number;
  priceNow: number;
}

export function computeFit(all: Joined[], s: FitSettings): Fit | null {
  const aumMaAll = movingAvg(all.map((r) => r.aum), s.ma);
  const priceMaAll = movingAvg(all.map((r) => r.price), s.ma);
  const last = all[all.length - 1].d;
  const start = s.from ?? rangeStart(last, s.range);

  const base: { d: string; price: number; priceMa: number; aumMa: number; ratioPrice: number }[] = [];
  all.forEach((r, i) => {
    const am = aumMaAll[i];
    const pm = priceMaAll[i];
    if (am == null || pm == null) return;
    if (start && r.d < start) return;
    base.push({ d: r.d, price: r.price, priceMa: pm, aumMa: am, ratioPrice: s.aumOnly ? r.price : pm });
  });
  if (base.length < 20) return null;

  const x = base.map((r) => r.aumMa);
  const y = base.map((r) => r.price);
  const fit = ols(x, y);
  const lags = nwLags(base.length);

  const ratios = base.map((r) => r.ratioPrice / r.aumMa);
  const ratioMean = mean(ratios);
  const ratioSd = sd(ratios);
  const ratioNow = ratios[ratios.length - 1];

  const rows: FitRow[] = base.map((r, i) => {
    const model = fit.a + fit.b * r.aumMa;
    return { ...r, ratio: ratios[i], model, modelRatio: r.price / model };
  });
  const mr = rows.map((r) => r.modelRatio);
  const mrMean = mean(mr);
  const mrSd = sd(mr);
  const mrNow = mr[mr.length - 1];

  let r: number;
  let corrN = base.length;
  if (s.corr === "levels") r = fit.r;
  else {
    // both series averaged over the same n days, then day-to-day % change
    r = corr(pctChanges(x), pctChanges(base.map((row) => row.priceMa)));
    corrN = base.length - 1;
  }

  // Holdout: fit on the first 80%, score the last 20% against "price unchanged".
  const hN = Math.max(5, Math.round(base.length * 0.2));
  const trainX = x.slice(0, -hN), trainY = y.slice(0, -hN);
  const tf = ols(trainX, trainY);
  let modelErr = 0, naiveErr = 0;
  for (let i = base.length - hN; i < base.length; i++) {
    modelErr += Math.abs(tf.a + tf.b * x[i] - y[i]) / y[i];
    naiveErr += Math.abs(y[i - 1] - y[i]) / y[i];
  }

  const aumMaNow = x[x.length - 1];
  const priceNow = y[y.length - 1];
  return {
    rows,
    n: base.length,
    start: base[0].d,
    end: base[base.length - 1].d,
    ratioMean,
    ratioSd,
    ratioNow,
    ratioZ: (ratioNow - ratioMean) / ratioSd,
    aumMaNow,
    ratioFair: ratioMean * aumMaNow,
    a: fit.a,
    b: fit.b,
    rLevels: fit.r,
    r2Levels: fit.r2,
    corrN,
    ma: s.ma,
    modelNow: fit.a + fit.b * aumMaNow,
    r,
    r2: r * r,
    nwT: neweyWestT(x, fit, lags),
    lags,
    dw: durbinWatson(fit.resid),
    aumMin: Math.min(...x),
    aumMax: Math.max(...x),
    holdoutN: hN,
    holdoutModelErr: modelErr / hN,
    holdoutNaiveErr: naiveErr / hN,
    mrMean,
    mrSd,
    mrNow,
    mrZ: (mrNow - mrMean) / mrSd,
    priceNow,
  };
}

export function strength(r: number): { label: string; cls: string } {
  const a = Math.abs(r);
  if (a >= 0.7) return { label: "Strong", cls: "aa-fit-badge--strong" };
  if (a >= 0.4) return { label: "Moderate", cls: "aa-fit-badge--moderate" };
  return { label: "Weak", cls: "aa-fit-badge--weak" };
}
