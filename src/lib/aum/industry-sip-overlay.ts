// AMC Analytics → Industry SIP: the selected AMC's Ratio, Regression ratio
// and PE lines stacked under the industry SIP YoY % chart (2026-12-03, the
// user's design). Each line is the one its own tab draws, on the Ratio /
// Regression toolbar's Moving avg and AUM-only avg and the SIP chart's
// range; this module turns the daily series into month averages and
// measures how each one moves with SIP YoY % -- correlation and R², with SIP
// shifted by the lead / lag the user steps through (±6 months). Pure, so
// it's tested.

import type { RegressionResult } from "../amc-stock/regression-engine";
import { computeModelRatioLadder } from "../amc-stock/model-ratio";
import { shiftMonth } from "./industry-sip";

export type SipOverlayKey = "ratio" | "regression" | "pe";
export const SIP_OVERLAY_KEYS: SipOverlayKey[] = ["ratio", "regression", "pe"];

export interface DatedValue {
  date: string;
  value: number;
}

/** Fewer paired months than this and no correlation is shown (SBI had 4 when this was built). */
export const MIN_CORRELATION_MONTHS = 6;
/** How far the SIP lead / lag stepper goes either way, in months. */
export const MAX_SIP_SHIFT_MONTHS = 6;

/** The Regression tab's Share price ÷ Model, one point per session of the levels line. */
export function regressionRatioSeries(result: RegressionResult | null): DatedValue[] {
  return (computeModelRatioLadder(result)?.points ?? []).map((p) => ({ date: p.date, value: p.ratio }));
}

/** The PE chart's daily TTM PE (blank days dropped), from `fromDate` on. */
export function peDailySeries(points: readonly { date: string; pe: number | null }[], fromDate: string | null): DatedValue[] {
  return points.flatMap((p) => (p.pe !== null && Number.isFinite(p.pe) && (fromDate === null || p.date >= fromDate) ? [{ date: p.date, value: p.pe }] : []));
}

/** Month key ("2026-10") → the average of that month's daily values. */
export function monthlyAverages(rows: readonly DatedValue[]): Map<string, number> {
  const sums = new Map<string, { sum: number; n: number }>();
  for (const r of rows) {
    const k = r.date.slice(0, 7);
    const s = sums.get(k) ?? { sum: 0, n: 0 };
    s.sum += r.value;
    s.n += 1;
    sums.set(k, s);
  }
  return new Map([...sums].map(([k, s]) => [k, s.sum / s.n]));
}

/** Pearson correlation; null when there are fewer than 2 pairs or either side doesn't vary. */
export function pearson(a: readonly number[], b: readonly number[]): number | null {
  const n = Math.min(a.length, b.length);
  if (n < 2) return null;
  const ma = a.slice(0, n).reduce((s, v) => s + v, 0) / n;
  const mb = b.slice(0, n).reduce((s, v) => s + v, 0) / n;
  let cov = 0;
  let va = 0;
  let vb = 0;
  for (let i = 0; i < n; i++) {
    cov += (a[i] - ma) * (b[i] - mb);
    va += (a[i] - ma) ** 2;
    vb += (b[i] - mb) ** 2;
  }
  return va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : null;
}

export interface SipCorrelation {
  r: number;
  /** Paired months used. */
  n: number;
}

/**
 * The line's correlation with SIP YoY % over `months` (the SIP chart's
 * months), pairing SIP in month m with the line in month m + shift.
 */
export function sipCorrelation(
  sipYoy: ReadonlyMap<string, number>,
  line: ReadonlyMap<string, number>,
  months: readonly string[],
  shift = 0
): SipCorrelation | null {
  const a: number[] = [];
  const b: number[] = [];
  for (const m of months) {
    const s = sipYoy.get(m);
    const v = line.get(shiftMonth(m, shift));
    if (s !== undefined && v !== undefined) {
      a.push(s);
      b.push(v);
    }
  }
  if (a.length < MIN_CORRELATION_MONTHS) return null;
  const r = pearson(a, b);
  return r === null ? null : { r, n: a.length };
}

export interface ShiftedCorrelation extends SipCorrelation {
  /** r², the share of the line's month-to-month variation a straight line on SIP YoY explains. */
  r2: number;
}

/**
 * The AMC line against SIP YoY with SIP shifted `shift` months, exactly as
 * the chart draws it: for each month x the chart shows (`chartMonths`), the
 * line's month x is paired with SIP from month x − shift (taken from the full
 * SIP history, so a shift doesn't drop months at the window's edge when that
 * SIP exists). shift > 0: SIP leads -- January's SIP against March's line at +2.
 */
export function shiftedSipCorrelation(
  sipYoyAll: ReadonlyMap<string, number>,
  line: ReadonlyMap<string, number>,
  chartMonths: readonly string[],
  shift: number
): ShiftedCorrelation | null {
  const c = sipCorrelation(
    sipYoyAll,
    line,
    chartMonths.map((x) => shiftMonth(x, -shift)),
    shift
  );
  return c ? { ...c, r2: c.r * c.r } : null;
}

/** Month averages without the month `skip` (the current, still-running month), for correlations. */
export function completeMonthlyAverages(rows: readonly DatedValue[], skip: string | null): Map<string, number> {
  const m = monthlyAverages(rows);
  if (skip !== null) m.delete(skip);
  return m;
}

/** "same month", "SIP leads by 2 months", "SIP lags by 1 month" for a SIP shift. */
export function sipShiftText(shift: number): string {
  if (shift === 0) return "same month";
  const n = Math.abs(shift);
  return `SIP ${shift > 0 ? "leads" : "lags"} by ${n} month${n === 1 ? "" : "s"}`;
}
