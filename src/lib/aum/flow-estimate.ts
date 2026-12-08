import { firstDayOfNextMonth, nextReportPeriod } from "./report-period";

// Whether `dateStr` falls in the "extra lag" window this estimate exists to
// patch, and if so, the flat amount to add -- the SAME amount every
// qualifying day, never scaled by how far into the gap it is (averages over
// a window prorate it by gap days instead -- proratedFlowAdjustment). That window
// opens a full calendar month after the current report period's own
// month-end, not the day right after it: e.g. current report period =
// August -> September is a normal, fully-expected "still using last
// month's holdings" month (no adjustment at all, regardless of the
// toggle), and the gap only opens on October 1 -- because by October 1 a
// whole month (September) has fully closed in reality without its own
// file having arrived yet, which is specifically the ~15-20 day lag this
// patches. That boundary is deliberately the exact same date
// reclaimForwardGap() will later recompute from once the awaited file
// lands (firstDayOfNextMonth of the NEW period), so the patch covers
// precisely the days that eventually get overwritten with real data and
// require no separate "turn it off" step. This is the one place the
// formula is written; compute-live-aum.ts's point-in-time estimate and
// getAverageAumForRange below both call it, so neither can drift out of
// sync with the other.
export function flowAdjustmentForDate(dateStr: string, netFlowCr: number, reportPeriod: string): number | null {
  return dateStr < flowGapStartDate(reportPeriod) ? null : netFlowCr;
}

/** First date of the "extra lag" gap flowAdjustmentForDate patches. */
export function flowGapStartDate(reportPeriod: string): string {
  return firstDayOfNextMonth(nextReportPeriod(reportPeriod));
}

/**
 * The flow add-on for an AVERAGE over a window, prorated by how many of the
 * window's days fall inside the gap: netFlowCr x (gapDays / totalDays).
 * That's exactly what averaging "liveAumCr + netFlowCr on every gap day"
 * gives, so a 5-day window wholly in the gap gets the full amount while a
 * quarter or financial-year average moves only by its gap share -- the same
 * shape the real data takes once the awaited file lands and only the gap
 * days get re-based. null when no day falls in the gap.
 */
export function proratedFlowAdjustment(netFlowCr: number, gapDays: number, totalDays: number): number | null {
  if (gapDays <= 0 || totalDays <= 0) return null;
  return (netFlowCr * Math.min(gapDays, totalDays)) / totalDays;
}

/**
 * The same estimate applied point by point: every point dated on/after the
 * gap start gets netFlowCr added. Averages, exits, ratios and fits computed
 * from the returned series therefore pick up the estimate in proportion to
 * how many gap days they cover. Returns the input unchanged when no point is
 * in the gap.
 */
export function applyFlowToPoints<T extends { date: string; liveAumCr: number }>(
  points: T[],
  netFlowCr: number,
  reportPeriod: string
): T[] {
  const gapStart = flowGapStartDate(reportPeriod);
  if (!points.some((p) => p.date >= gapStart)) return points;
  return points.map((p) => (p.date >= gapStart ? { ...p, liveAumCr: p.liveAumCr + netFlowCr } : p));
}
