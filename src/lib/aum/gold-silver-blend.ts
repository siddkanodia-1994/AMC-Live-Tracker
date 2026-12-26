import type { AumHistoryPoint } from "./history";
import { lastDayOfReportMonth } from "./report-period";
import type { AmcLiveAum } from "./types";

// Client-safe (no DB import) blending of one AMC's Gold+Silver AUM into its
// own detail page: the AUM Trend chart and the Live/Daily/Reported cards.
// The Overview's equivalents run server-side (blendGoldSilverIntoHistory in
// history.ts, applyGoldSilverBlendToLiveSnapshot in compute-live-aum.ts).

/** One AMC's combined Gold+Silver AUM for a day. Series are sorted by date, ascending. */
export interface GoldSilverPoint {
  date: string;
  aumCr: number;
}

/**
 * The value on `date`, or the closest earlier one, or 0 when there is none
 * -- the same fallback as getGoldSilverAumOnOrBefore (etf/average-aum.ts),
 * since NAVs are published after equity prices.
 */
export function goldSilverOnOrBefore(series: GoldSilverPoint[], date: string): number {
  let lo = 0;
  let hi = series.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid].date <= date) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 ? series[lo - 1].aumCr : 0;
}

/**
 * Live AUM gets each day's own Gold/Silver AUM. Reported AUM is a month-end
 * figure held flat until the next import, so it gets the Gold/Silver AUM at
 * that same report month's end, not the day's.
 */
export function blendHistory(history: AumHistoryPoint[], series: GoldSilverPoint[]): AumHistoryPoint[] {
  return history.map((p) => ({
    ...p,
    liveAumCr: p.liveAumCr + goldSilverOnOrBefore(series, p.date),
    reportedAumCr:
      p.reportedAumCr === null
        ? null
        : p.reportedAumCr + goldSilverOnOrBefore(series, lastDayOfReportMonth(p.reportPeriod)),
  }));
}

export interface BlendedAmc {
  amc: AmcLiveAum;
  liveGoldSilverCr: number;
  reportedGoldSilverCr: number;
}

/**
 * Only the Live, previous-day and Reported figures (and the changes derived
 * from them) include Gold/Silver. Cash, debt, net flow and holdings describe
 * the equity book and are left as they are.
 */
export function blendAmc(
  amc: AmcLiveAum,
  series: GoldSilverPoint[],
  priceAsOfDate: string,
  previousDate: string | null
): BlendedAmc {
  const live = goldSilverOnOrBefore(series, priceAsOfDate);
  const reported = goldSilverOnOrBefore(series, lastDayOfReportMonth(amc.reportPeriod));
  const liveAumCr = amc.liveAumCr + live;
  const reportedAumCr = amc.reportedAumCr + reported;
  const deltaCr = liveAumCr - reportedAumCr;

  let { previousDayLiveAumCr, oneDayChangePct } = amc;
  if (amc.previousDayLiveAumCr !== null) {
    const previous = previousDate !== null ? goldSilverOnOrBefore(series, previousDate) : live;
    previousDayLiveAumCr = amc.previousDayLiveAumCr + previous;
    if (amc.oneDayChangePct !== null && previousDayLiveAumCr !== 0) {
      // From the equity % rather than live minus previous: in historical
      // views the previous-day figure leaves out holdings with no 1D price.
      const equityChangeCr = amc.oneDayChangePct * amc.previousDayLiveAumCr;
      oneDayChangePct = (equityChangeCr + live - previous) / previousDayLiveAumCr;
    }
  }

  return {
    amc: {
      ...amc,
      liveAumCr,
      flowAdjustedLiveAumCr: amc.flowAdjustedLiveAumCr !== null ? amc.flowAdjustedLiveAumCr + live : null,
      reportedAumCr,
      deltaCr,
      deltaPct: reportedAumCr !== 0 ? deltaCr / reportedAumCr : 0,
      previousDayLiveAumCr,
      oneDayChangePct,
    },
    liveGoldSilverCr: live,
    reportedGoldSilverCr: reported,
  };
}
