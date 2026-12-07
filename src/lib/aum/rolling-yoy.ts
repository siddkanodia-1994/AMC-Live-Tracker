// AMC Analytics → Industry SIP: the selected AMC's daily AUM YoY on an
// N-day average (2026-12-07, the user's design). For each session d, the
// average daily AUM over the last N calendar days (d−N+1 … d) is compared
// with the average over the same N days a year earlier; the Ratio,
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

/** Prefix sums over sorted rows, for O(log n) window averages. */
class WindowIndex {
  private readonly dates: string[];
  private readonly prefix: number[];
  constructor(rows: readonly DatedValue[]) {
    this.dates = rows.map((r) => r.date);
    this.prefix = [0];
    for (const r of rows) this.prefix.push(this.prefix.at(-1)! + r.value);
  }
  get first(): string | null {
    return this.dates[0] ?? null;
  }
  // First index with date >= d.
  private lower(d: string): number {
    let lo = 0;
    let hi = this.dates.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.dates[mid] < d) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  /** Average of the values dated from..to (inclusive); null when no session falls in it. */
  average(from: string, to: string): number | null {
    const i = this.lower(from);
    const j = this.lower(addDays(to, 1));
    return j > i ? (this.prefix[j] - this.prefix[i]) / (j - i) : null;
  }
}

function sorted(rows: readonly DatedValue[]): DatedValue[] {
  return rows.filter((r) => Number.isFinite(r.value)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * Each session's average over its last `days` calendar days. A session is
 * left out until a whole window of history sits behind it, so the first
 * point isn't the average of a couple of days.
 */
export function rollingAverage(rows: readonly DatedValue[], days: number): DatedValue[] {
  const s = sorted(rows);
  const idx = new WindowIndex(s);
  const first = idx.first;
  if (first === null) return [];
  const out: DatedValue[] = [];
  for (const r of s) {
    const from = addDays(r.date, -(days - 1));
    if (from < first) continue;
    const v = idx.average(from, r.date);
    if (v !== null) out.push({ date: r.date, value: v });
  }
  return out;
}

/**
 * Daily AUM YoY on an N-day average: for each session d, avg(d−N+1 … d) ÷
 * avg(the same N days a year earlier) − 1, as a fraction (0.12 = +12%).
 * A session is left out until a whole year-earlier window sits inside the
 * history, so the series starts N−1 days after the history's first
 * anniversary.
 */
export function rollingYoy(rows: readonly DatedValue[], days: number): DatedValue[] {
  const s = sorted(rows);
  const idx = new WindowIndex(s);
  const first = idx.first;
  if (first === null) return [];
  const out: DatedValue[] = [];
  for (const r of s) {
    const from = addDays(r.date, -(days - 1));
    const prevTo = yearEarlier(r.date);
    const prevFrom = yearEarlier(from);
    if (prevFrom < first) continue;
    const now = idx.average(from, r.date);
    const prev = idx.average(prevFrom, prevTo);
    if (now === null || prev === null || prev === 0) continue;
    out.push({ date: r.date, value: now / prev - 1 });
  }
  return out;
}

/** The first date `rollingYoy` can give for a history starting `firstDate`. */
export function firstRollingYoyDate(firstDate: string, days: number): string {
  // prevFrom = yearEarlier(d − N + 1) ≥ first  ⇔  d ≥ first + 1y + N − 1.
  const anniversary = `${Number(firstDate.slice(0, 4)) + 1}${firstDate.slice(4)}`;
  return addDays(anniversary, days - 1);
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
