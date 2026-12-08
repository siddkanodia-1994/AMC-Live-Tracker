import { addDaysToDateString } from "../utils/date";
import { isTradingDay } from "../utils/market-hours";

// The AUM Summary's "FY (proj.)" row: the financial year's daily-average AUM
// if today's AUM held for every trading day left in it. The days observed so
// far keep their own values; each remaining NSE trading day (weekends and
// NSE holidays left out, as the ledger's own averages do) counts at the exit
// AUM. Pure, so it runs in the browser and in tests.

/** NSE trading days strictly after `from`, up to and including `to` (YYYY-MM-DD). */
export function tradingDaysAfter(from: string, to: string): number {
  let n = 0;
  for (let d = addDaysToDateString(from, 1); d <= to; d = addDaysToDateString(d, 1)) {
    // Midday IST, so the IST calendar day is the date itself.
    if (isTradingDay(new Date(`${d}T06:30:00Z`))) n++;
  }
  return n;
}

/** "FY 2027" → 2027. */
export function fyNumber(label: string | null | undefined): number | null {
  const m = label?.match(/^FY (\d{4})$/);
  return m ? Number(m[1]) : null;
}

export interface FyProjection {
  value: number;
  observedDays: number;
  remainingDays: number;
}

/**
 * The full-year average: (observed average × observed days + exit AUM ×
 * remaining trading days) ÷ all days. Null without an observed average or
 * an exit AUM.
 */
export function projectFyAverage(
  observed: { value: number | null; days: number },
  exitAum: number | null,
  lastDate: string | null,
  fiscalYear: number
): FyProjection | null {
  if (observed.value == null || observed.days <= 0 || exitAum == null || !Number.isFinite(exitAum) || !lastDate) return null;
  const remainingDays = tradingDaysAfter(lastDate, `${fiscalYear}-03-31`);
  const value = (observed.value * observed.days + exitAum * remainingDays) / (observed.days + remainingDays);
  return { value, observedDays: observed.days, remainingDays };
}
