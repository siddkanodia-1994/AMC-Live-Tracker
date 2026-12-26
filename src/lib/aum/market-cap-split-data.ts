import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { amcPeriods, amcs, holdings } from "../db/schema";
import { getEtfDailyAumByAmcIds, getGoldSilverAumOnOrBefore } from "../etf/average-aum";
import { addDaysToDateString } from "../utils/date";
import { getAvailableReportPeriods } from "./aum-growth";
import { computeLiveAum, computeLiveAumForAmcs } from "./compute-live-aum";
import { computeMarketCapSplit, isEquityHolding, type MarketCapAmcInput, type MarketCapSplitResult } from "./market-cap-split";
import { lastDayOfReportMonth } from "./report-period";

// How far back to look for a Gold/Silver NAV: covers weekends, holidays and
// NAVs published a day late.
const GOLD_SILVER_LOOKBACK_DAYS = 15;

async function getGoldSilverByAmcId(amcIds: number[], date: string): Promise<Map<number, number>> {
  const series = await getEtfDailyAumByAmcIds(amcIds, addDaysToDateString(date, -GOLD_SILVER_LOOKBACK_DAYS), date);
  return new Map(amcIds.map((id) => [id, getGoldSilverAumOnOrBefore(series.get(id), date)]));
}

/**
 * Every AMC's large/mid/small-cap split: on live prices by default, or on
 * the reported month-end values of `period`. `blendGoldSilverAmcIds` is the
 * header toggle's selection, as in /api/live-aum.
 */
export async function getMarketCapSplit(options: {
  period?: string;
  blendGoldSilverAmcIds: number[];
}): Promise<MarketCapSplitResult> {
  const availableReportPeriods = await getAvailableReportPeriods();
  const period = options.period && availableReportPeriods.includes(options.period) ? options.period : null;

  if (period === null) {
    const snapshot = await computeLiveAum();
    const [views, goldSilver] = await Promise.all([
      computeLiveAumForAmcs(snapshot.amcs.map((a) => a.slug)),
      getGoldSilverByAmcId(options.blendGoldSilverAmcIds, snapshot.priceAsOfDate),
    ]);
    const inputs = views.flatMap((view): MarketCapAmcInput[] =>
      view === null
        ? []
        : [
            {
              amcId: view.amc.amcId,
              slug: view.amc.slug,
              overviewName: view.amc.overviewName,
              equityAumCr: view.amc.liveAumCr,
              goldSilverCr: goldSilver.get(view.amc.amcId) ?? null,
              holdings: view.holdings.map((h) => ({
                isin: h.isin,
                mcapClassification: h.mcapClassification,
                isEquity: isEquityHolding(h.priceSource !== "not_priceable", h.isin),
                valueCr: h.liveMarketValueCr,
              })),
            },
          ]
    );
    return {
      period: null,
      holdingsPeriod: snapshot.reportPeriod,
      priceAsOfDate: snapshot.priceAsOfDate,
      availableReportPeriods,
      rows: computeMarketCapSplit(inputs),
    };
  }

  const monthEnd = lastDayOfReportMonth(period);
  const [amcRows, holdingRows, goldSilver] = await Promise.all([
    db
      .select({
        amcId: amcPeriods.amcId,
        slug: amcs.slug,
        overviewName: amcs.overviewName,
        reportedAumCr: amcPeriods.reportedAumCr,
      })
      .from(amcPeriods)
      .innerJoin(amcs, eq(amcPeriods.amcId, amcs.id))
      .where(eq(amcPeriods.reportPeriod, period)),
    db
      .select({
        amcId: holdings.amcId,
        isin: holdings.isin,
        mcapClassification: holdings.mcapClassification,
        isPriceable: holdings.isPriceable,
        marketValueCr: holdings.marketValueCr,
      })
      .from(holdings)
      .where(eq(holdings.reportPeriod, period)),
    getGoldSilverByAmcId(options.blendGoldSilverAmcIds, monthEnd),
  ]);

  const holdingsByAmcId = new Map<number, MarketCapAmcInput["holdings"]>();
  for (const h of holdingRows) {
    const list = holdingsByAmcId.get(h.amcId) ?? [];
    list.push({
      isin: h.isin,
      mcapClassification: h.mcapClassification,
      isEquity: isEquityHolding(h.isPriceable, h.isin),
      valueCr: Number(h.marketValueCr),
    });
    holdingsByAmcId.set(h.amcId, list);
  }

  return {
    period,
    holdingsPeriod: period,
    priceAsOfDate: monthEnd,
    availableReportPeriods,
    rows: computeMarketCapSplit(
      amcRows.map((amc) => ({
        amcId: amc.amcId,
        slug: amc.slug,
        overviewName: amc.overviewName,
        equityAumCr: Number(amc.reportedAumCr),
        goldSilverCr: goldSilver.get(amc.amcId) ?? null,
        holdings: holdingsByAmcId.get(amc.amcId) ?? [],
      }))
    ),
  };
}
