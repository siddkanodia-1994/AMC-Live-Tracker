import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "../db/client";
import { amcHistoricalAumAnchor, amcHistoricalAumEstimate, amcListedStock, indexDailyLevel, isinDailyPrice } from "../db/schema";

const NIFTY_500 = "NIFTY_500";
const BATCH_SIZE = 500;

/**
 * The last date on/before `calendarMonthEnd` that has a NIFTY_500 row --
 * index_daily_level only has rows for real trading days, so this doubles
 * as "the last actual NSE trading day of that month" without needing a
 * 2023-2025 holiday list (which doesn't exist in this codebase; see the
 * historical-backfill plan's audit of market-hours.ts).
 */
export async function resolveMonthEndTradingDate(calendarMonthEnd: string): Promise<string> {
  const [row] = await db
    .select({ snapshotDate: indexDailyLevel.snapshotDate })
    .from(indexDailyLevel)
    .where(and(eq(indexDailyLevel.indexKey, NIFTY_500), lte(indexDailyLevel.snapshotDate, calendarMonthEnd)))
    .orderBy(sql`${indexDailyLevel.snapshotDate} desc`)
    .limit(1);
  if (!row) throw new Error(`No NIFTY_500 index_daily_level row on or before ${calendarMonthEnd}`);
  return row.snapshotDate;
}

export interface HistoricalBackfillResult {
  amcId: number;
  anchorsUsed: number;
  segmentsComputed: number;
  rowsWritten: number;
  firstWrittenDate: string | null;
  lastWrittenDate: string | null;
  priceFloorDate: string | null;
  warnings: string[];
  /** The rows computed for the window (written unless `dryRun`). */
  rows: { snapshotDate: string; estimatedAumCr: number }[];
}

/** One monthly anchor as the compounding reads it. */
export interface HistoricalAumAnchorInput {
  reportMonth: string;
  monthEndDate: string;
  exitAumCr: number | string;
}

export interface HistoricalBackfillOptions {
  // Skip the "no share price to compare against yet" truncation entirely
  // -- for AMCs/windows meant for AUM-only views (e.g. the Summary tab),
  // which never need a corresponding share price. Default false preserves
  // the original behavior for every existing caller.
  ignorePriceFloor?: boolean;
  // Bound written rows to [minDate, maxDate] (inclusive) regardless of how
  // far back the anchors would otherwise allow -- lets a caller backfill a
  // narrower window than this AMC's full anchor history supports, without
  // touching rows outside that window.
  minDate?: string;
  maxDate?: string;
  // Use these anchors instead of reading amc_historical_aum_anchor -- lets
  // a backfill preview corrected/added months before writing them.
  anchorsOverride?: HistoricalAumAnchorInput[];
  // Compute and return the rows without writing anything.
  dryRun?: boolean;
  // NIFTY_500 closes not (yet) in index_daily_level, used alongside it --
  // lets a dry run preview a segment whose start level isn't stored yet.
  extraNiftyLevels?: { snapshotDate: string; levelValue: number | string }[];
}

/**
 * Computes and upserts amc_historical_aum_estimate for one AMC, bridging
 * its amc_historical_aum_anchor monthly points with NIFTY_500's daily
 * return (compounded forward each month, then multiplicatively ramped so
 * the month lands exactly on the next anchor -- see the plan's algorithm
 * writeup). By default, rows are truncated to this AMC's own earliest
 * isin_daily_price date: if that AMC's own stock listed later than some
 * anchors, earlier months are used only to seed the compounding chain,
 * never written as output (per explicit user decision -- don't store AUM
 * for a stretch that has no share price to ever compare it against).
 * `options.ignorePriceFloor` opts a specific call out of this truncation
 * (confirmed 2026-10: ICICI Prudential/Canara Robeco/SBI Mutual Fund's
 * own AUM-only Jan-Dec 2025 backfill, for the Summary tab, which has no
 * share-price dependency at all) -- the compounding/drift-correction math
 * itself never depends on price either way.
 *
 * Ordering dependency: the AMC's historical share price data must already
 * be ingested (isin_daily_price) before this runs, since the price floor
 * is read from real data, not a config value. If none is found yet, this
 * AMC is skipped entirely (returns rowsWritten: 0) rather than guessing --
 * unaffected by `ignorePriceFloor`, which only skips the per-day floor
 * check below, not this AMC-level "is this AMC's stock tracked at all"
 * precondition.
 */
export async function computeHistoricalAumEstimates(
  amcId: number,
  options?: HistoricalBackfillOptions
): Promise<HistoricalBackfillResult> {
  const warnings: string[] = [];
  const anchors: HistoricalAumAnchorInput[] = options?.anchorsOverride
    ? [...options.anchorsOverride].sort((a, b) => (a.monthEndDate < b.monthEndDate ? -1 : a.monthEndDate > b.monthEndDate ? 1 : 0))
    : await db
        .select()
        .from(amcHistoricalAumAnchor)
        .where(eq(amcHistoricalAumAnchor.amcId, amcId))
        .orderBy(asc(amcHistoricalAumAnchor.monthEndDate));

  if (anchors.length < 2) {
    warnings.push(`Only ${anchors.length} anchor(s) found -- need at least 2 to compound between.`);
    return { amcId, anchorsUsed: anchors.length, segmentsComputed: 0, rowsWritten: 0, firstWrittenDate: null, lastWrittenDate: null, priceFloorDate: null, warnings, rows: [] };
  }

  const [listedStock] = await db.select({ isin: amcListedStock.isin }).from(amcListedStock).where(eq(amcListedStock.amcId, amcId));
  if (!listedStock) {
    warnings.push("No amc_listed_stock row for this AMC -- skipped (no share price to ever truncate against).");
    return { amcId, anchorsUsed: anchors.length, segmentsComputed: 0, rowsWritten: 0, firstWrittenDate: null, lastWrittenDate: null, priceFloorDate: null, warnings, rows: [] };
  }

  const [earliestPrice] = await db
    .select({ snapshotDate: isinDailyPrice.snapshotDate })
    .from(isinDailyPrice)
    .where(eq(isinDailyPrice.isin, listedStock.isin))
    .orderBy(asc(isinDailyPrice.snapshotDate))
    .limit(1);

  if (!earliestPrice) {
    warnings.push("No isin_daily_price rows yet for this AMC's own stock -- skipped. Ingest share price data first.");
    return { amcId, anchorsUsed: anchors.length, segmentsComputed: 0, rowsWritten: 0, firstWrittenDate: null, lastWrittenDate: null, priceFloorDate: null, warnings, rows: [] };
  }
  const priceFloorDate = earliestPrice.snapshotDate;

  const rowsToWrite: (typeof amcHistoricalAumEstimate.$inferInsert)[] = [];
  let segmentsComputed = 0;

  for (let i = 0; i < anchors.length - 1; i++) {
    const start = anchors[i];
    const end = anchors[i + 1];
    const startDate = start.monthEndDate;
    const endDate = end.monthEndDate;
    const startAum = Number(start.exitAumCr);
    const endAum = Number(end.exitAumCr);

    const stored = await db
      .select({ snapshotDate: indexDailyLevel.snapshotDate, levelValue: indexDailyLevel.levelValue })
      .from(indexDailyLevel)
      .where(and(eq(indexDailyLevel.indexKey, NIFTY_500), gte(indexDailyLevel.snapshotDate, startDate), lte(indexDailyLevel.snapshotDate, endDate)))
      .orderBy(asc(indexDailyLevel.snapshotDate));
    let levels: { snapshotDate: string; levelValue: number | string }[] = stored;
    const extra = (options?.extraNiftyLevels ?? []).filter((l) => l.snapshotDate >= startDate && l.snapshotDate <= endDate);
    if (extra.length > 0) {
      const byDate = new Map<string, number | string>(stored.map((l) => [l.snapshotDate, l.levelValue]));
      for (const l of extra) if (!byDate.has(l.snapshotDate)) byDate.set(l.snapshotDate, l.levelValue);
      levels = [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([snapshotDate, levelValue]) => ({ snapshotDate, levelValue }));
    }

    if (levels.length < 2 || levels[0].snapshotDate !== startDate || levels[levels.length - 1].snapshotDate !== endDate) {
      warnings.push(`Segment ${start.reportMonth}->${end.reportMonth}: missing/misaligned NIFTY_500 rows -- skipped.`);
      continue;
    }

    const tradingDays = levels.slice(1);
    const n = tradingDays.length;
    let rawCompounded = startAum;
    const rawSeries: { date: string; raw: number }[] = [];
    for (let j = 0; j < n; j++) {
      const prevLevel = Number(levels[j].levelValue);
      const currLevel = Number(tradingDays[j].levelValue);
      rawCompounded = rawCompounded * (currLevel / prevLevel);
      rawSeries.push({ date: tradingDays[j].snapshotDate, raw: rawCompounded });
    }

    const rawFinal = rawSeries[n - 1].raw;
    const scaleFactorFinal = endAum / rawFinal;

    for (let j = 0; j < n; j++) {
      const position = j + 1; // 1-indexed; position === n is endDate itself
      const scale = 1 + (scaleFactorFinal - 1) * (position / n);
      const date = rawSeries[j].date;
      if (!options?.ignorePriceFloor && date < priceFloorDate) continue; // truncate: no share price to compare against yet
      if (options?.minDate && date < options.minDate) continue;
      if (options?.maxDate && date > options.maxDate) continue;

      rowsToWrite.push({
        amcId,
        snapshotDate: date,
        estimatedAumCr: String(rawSeries[j].raw * scale),
        rawCompoundedAumCr: String(rawSeries[j].raw),
        anchorMonthEndDate: endDate,
      });
    }
    segmentsComputed++;
  }

  for (let i = 0; !options?.dryRun && i < rowsToWrite.length; i += BATCH_SIZE) {
    const batch = rowsToWrite.slice(i, i + BATCH_SIZE);
    await db
      .insert(amcHistoricalAumEstimate)
      .values(batch)
      .onConflictDoUpdate({
        target: [amcHistoricalAumEstimate.amcId, amcHistoricalAumEstimate.snapshotDate],
        set: {
          estimatedAumCr: sql`excluded.estimated_aum_cr`,
          rawCompoundedAumCr: sql`excluded.raw_compounded_aum_cr`,
          anchorMonthEndDate: sql`excluded.anchor_month_end_date`,
          computedAt: sql`now()`,
        },
      });
  }

  return {
    amcId,
    anchorsUsed: anchors.length,
    segmentsComputed,
    rowsWritten: options?.dryRun ? 0 : rowsToWrite.length,
    firstWrittenDate: rowsToWrite[0]?.snapshotDate ?? null,
    lastWrittenDate: rowsToWrite[rowsToWrite.length - 1]?.snapshotDate ?? null,
    priceFloorDate,
    warnings,
    rows: rowsToWrite.map((r) => ({ snapshotDate: r.snapshotDate, estimatedAumCr: Number(r.estimatedAumCr) })),
  };
}
