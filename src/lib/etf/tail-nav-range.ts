import { addDaysToDateString } from "../utils/date";

// An anchor can fall on a non-trading day, whose NAV is the previous trading
// day's. No market break comes close to this many days.
const ANCHOR_LOOKBACK_DAYS = 10;

/**
 * How far back NAVs are needed to roll schemes forward from their last real
 * exit-AUM anchors.
 *
 * It must reach the earliest anchor even when the caller's startDate is
 * later: each day's roll-forward ratio divides by the anchor day's NAV
 * (confirmed bug otherwise: a false -23% QoQ for Nippon's Gold/Silver blend
 * once Q2FY27's anchors became the past quarter). It need not go further
 * back than that when startDate is years earlier, since closed segments are
 * read from etf_daily_aum_estimate -- fetching them all took over 10s.
 */
export function tailNavFetchStart(startDate: string, anchorDates: string[]): string {
  if (anchorDates.length === 0) return startDate;
  const earliestAnchor = anchorDates.reduce((min, d) => (d < min ? d : min));
  if (startDate > earliestAnchor) return earliestAnchor;
  const lookback = addDaysToDateString(earliestAnchor, -ANCHOR_LOOKBACK_DAYS);
  return startDate > lookback ? startDate : lookback;
}
