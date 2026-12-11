// AMC Analytics → Industry SIP: the selected AMC's daily AUM YoY on an
// N-day average (2026-12-07, the user's design). Days are trading days
// (sessions), as in the Ratio / Regression moving averages (the user's
// pick): for each session d, the average AUM over its last N sessions is
// compared with the N sessions ending on the same date a year earlier; the Ratio,
// Regression ratio and PE lines are put on the same N-day average so they
// line up date for date. Pure, so it's tested.

import type { DatedValue } from "./industry-sip-overlay";
import { pearson } from "./industry-sip-overlay";

/** Bounds for the Avg days box. */
export const MIN_AVG_DAYS = 1;
export const MAX_AVG_DAYS = 365;
export const DEFAULT_AVG_DAYS = 30;

const DAY_MS = 86_400_000;

function toMs(date: string): number {
  return Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
}

function toIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** `date` moved `days` calendar days. */
export function addDays(date: string, days: number): string {
  return toIso(toMs(date) + days * DAY_MS);
}

/** The same calendar date a year earlier (29 Feb → 28 Feb). */
export function yearEarlier(date: string): string {
  const y = Number(date.slice(0, 4)) - 1;
  const md = date.slice(5);
  if (md === "02-29") return `${y}-02-28`;
  return `${y}-${md}`;
}

/** Clamp a typed Avg days value to a whole number in range. */
export function clampAvgDays(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_AVG_DAYS;
  return Math.min(MAX_AVG_DAYS, Math.max(MIN_AVG_DAYS, Math.round(n)));
}

function sorted(rows: readonly DatedValue[]): DatedValue[] {
  return rows.filter((r) => Number.isFinite(r.value)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * Each session's average over its last `days` sessions (trading days, as
 * the Ratio / Regression moving averages count them). A session is left out
 * until a whole window sits behind it, so the first point isn't the average
 * of a couple of days.
 */
export function rollingAverage(rows: readonly DatedValue[], days: number): DatedValue[] {
  const s = sorted(rows);
  const out: DatedValue[] = [];
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    sum += s[i].value;
    if (i >= days) sum -= s[i - days].value;
    if (i >= days - 1) out.push({ date: s[i].date, value: sum / days });
  }
  return out;
}

/**
 * Daily AUM YoY on an N-session average: for each session d, the average of
 * its last N sessions ÷ the average of the N sessions ending on (or just
 * before) the same date a year earlier − 1, as a fraction (0.12 = +12%).
 * A session is left out until N sessions sit on or before that year-earlier
 * date, so the series starts about N sessions after the history's first
 * anniversary.
 */
export function rollingYoy(rows: readonly DatedValue[], days: number): DatedValue[] {
  const s = sorted(rows);
  const prefix = [0];
  for (const r of s) prefix.push(prefix.at(-1)! + r.value);
  const avgEndingAt = (end: number) => (prefix[end + 1] - prefix[end + 1 - days]) / days;
  const out: DatedValue[] = [];
  let j = -1; // last index dated on or before yearEarlier(s[i].date)
  for (let i = 0; i < s.length; i++) {
    if (i < days - 1) continue;
    const target = yearEarlier(s[i].date);
    while (j + 1 < s.length && s[j + 1].date <= target) j++;
    if (j < days - 1) continue;
    const prev = avgEndingAt(j);
    if (prev === 0) continue;
    out.push({ date: s[i].date, value: avgEndingAt(i) / prev - 1 });
  }
  return out;
}

export interface DailyCorrelation {
  r: number;
  r2: number;
  /** Paired sessions used. */
  n: number;
}

/** Fewer paired sessions than this and no correlation is shown. */
export const MIN_CORRELATION_DAYS = 60;

/** Pearson r / R² of two daily series over the dates both have. */
export function dailyCorrelation(a: readonly DatedValue[], b: readonly DatedValue[]): DailyCorrelation | null {
  const bm = new Map(b.map((r) => [r.date, r.value]));
  const xs: number[] = [];
  const ys: number[] = [];
  for (const r of a) {
    const v = bm.get(r.date);
    if (v !== undefined) {
      xs.push(r.value);
      ys.push(v);
    }
  }
  if (xs.length < MIN_CORRELATION_DAYS) return null;
  const r = pearson(xs, ys);
  return r === null ? null : { r, r2: r * r, n: xs.length };
}

/**
 * Growth ÷ PE (2026-12-07, the user's third chart): growth in percentage
 * points (0.126 → 12.6) over PE, for each dated PE value whose growth
 * `growthAt` finds. PE ≤ 0 is left out.
 */
export function growthOverPe(pe: readonly DatedValue[], growthAt: (date: string) => number | null | undefined): DatedValue[] {
  return growthPePairs(pe, growthAt).map((p) => ({ date: p.date, value: p.growth / p.pe }));
}

/** One dated (growth in % points, PE) pair: the inputs to Growth ÷ PE. */
export interface GrowthPePair {
  date: string;
  growth: number;
  pe: number;
}

/** The (growth % points, PE) pairs behind growthOverPe, on the same dates. */
export function growthPePairs(pe: readonly DatedValue[], growthAt: (date: string) => number | null | undefined): GrowthPePair[] {
  return pe.flatMap((p) => {
    const g = growthAt(p.date);
    return g === null || g === undefined || !(p.value > 0) ? [] : [{ date: p.date, growth: g * 100, pe: p.value }];
  });
}

/** Fewer pairs than this and no PE-on-growth fit is shown. */
export const MIN_GROWTH_PE_FIT = 6;

export interface GrowthPeFit {
  /** PE points per 1 % point of YoY growth. */
  slope: number;
  intercept: number;
  r: number;
  r2: number;
  n: number;
  /** The fitted pairs, each with the line's PE at its growth. */
  points: (GrowthPePair & { model: number })[];
}

/**
 * Least-squares line of PE on YoY growth (2026-12-10, the user's ask):
 * PE = slope × growth (% points) + intercept, over the given pairs. Null
 * with too few pairs or no spread in growth or PE.
 */
export function fitPeOnGrowth(pairs: readonly GrowthPePair[], minPairs: number = MIN_GROWTH_PE_FIT): GrowthPeFit | null {
  const n = pairs.length;
  if (n < minPairs) return null;
  let mx = 0;
  let my = 0;
  for (const p of pairs) {
    mx += p.growth;
    my += p.pe;
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pairs) {
    const dx = p.growth - mx;
    const dy = p.pe - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  if (!(sxx > 0) || !(syy > 0)) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const r = sxy / Math.sqrt(sxx * syy);
  return {
    slope,
    intercept,
    r,
    r2: r * r,
    n,
    points: pairs.map((p) => ({ ...p, model: slope * p.growth + intercept })),
  };
}

/** The Avg days values the PE-on-AUM-YoY fit is tried at (2026-12-11, the user's ask). */
export const AVG_DAYS_SWEEP = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 250] as const;

export interface AvgDaysFit {
  days: number;
  r: number;
  r2: number;
  n: number;
}

/**
 * The PE-on-AUM-YoY fit redone at each Avg days value, the way the Industry
 * SIP tab builds it: AUM YoY on an N-session average from `windowStart`, PE
 * (on the same N-session average when `averagePe`, as in the Avg view) from
 * the same lookback, paired by date. An Avg days value with fewer than
 * MIN_CORRELATION_DAYS pairs (a recent listing at a long average) is left out.
 */
export function fitPeOnAumYoyByAvgDays(
  aum: readonly DatedValue[],
  pe: readonly DatedValue[],
  windowStart: string | null,
  averagePe: boolean,
  daysList: readonly number[] = AVG_DAYS_SWEEP
): AvgDaysFit[] {
  return daysList.flatMap((days) => {
    const all = rollingYoy(aum, days);
    const yoy = windowStart ? all.filter((r) => r.date >= windowStart) : all;
    const from = yoy[0]?.date;
    if (!from) return [];
    const lookback = windowStart ? addDays(windowStart, -(2 * days + 10)) : null;
    const peIn = lookback ? pe.filter((r) => r.date >= lookback) : pe;
    const peRows = (averagePe ? rollingAverage(peIn, days) : peIn).filter((r) => r.date >= from);
    const g = new Map(yoy.map((r) => [r.date, r.value]));
    const fit = fitPeOnGrowth(growthPePairs(peRows, (d) => g.get(d)), MIN_CORRELATION_DAYS);
    return fit ? [{ days, r: fit.r, r2: fit.r2, n: fit.n }] : [];
  });
}
