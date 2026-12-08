import { eq, inArray, sql } from "drizzle-orm";
import { db } from "../db/client";
import { amcPeriods, amcs, appSettings, holdings, instrumentMap, isinDailyPrice, liveAumDailySnapshot } from "../db/schema";
import { segmentKey } from "../dhan/client";
import { fetchLtpsWithLease } from "./dhan-lease";
import { INDEX_KEYS, INDEX_SECURITY_IDS, type IndexKey } from "../dhan/indices";
import type { ExchangeSegment, LtpRequestItem } from "../dhan/types";
import { isBankDebtOrRepo, isCashEquivalent, isUsListedEquityIsin } from "../excel/instrument-classification";
import { getAllForeignPrices, getCachedUsdInrRate, type CachedForeignPrice } from "./foreign-pricing";
import { calendarDaysBetween, classifyForeignPriceAge, worseTier } from "./foreign-price-age";
import { getIndexLevelsAsOf, getPreviousIndexLevels } from "./index-benchmarks";
import { writeIndexDailyLevelRows } from "./index-level-store";
import { writeIsinDailyPriceRows } from "./isin-price-store";
import { getDismissedIsinsForToday } from "./last-close-dismissal";
import { getMutedIsins } from "./last-close-mute";
import { getActiveShareMultipliers, type ShareAdjustment } from "./share-adjustments";
import { CRORE, LIVE_AUM_CACHE_TTL_MS, OFF_HOURS_CACHE_TTL_MS } from "../utils/constants";
import { getIstDateString } from "../utils/date";
import { isMarketOpen, isTradingDay, lastTradingDayIstString, msUntilNextMarketOpen } from "../utils/market-hours";
import {
  getCachedHoldings,
  getCachedInstrumentMap,
  getCachedLiveAum,
  setCachedHoldings,
  setCachedInstrumentMap,
  setCachedLiveAum,
} from "./cache";
import {
  flowAdjustmentForDate,
  getAverageAumSinceReport,
  getEffectiveNetFlowForPeriod,
  getGapFlowForPeriod,
  type GapFlow,
  getPreviousDayIsinPrices,
  getPreviousDayLiveAum,
  getRolling90DayAverages,
  getTodayIsinPrices,
} from "./history";
import { getEtfDailyAumByAmcIds, getGoldSilverAumOnOrBefore } from "../etf/average-aum";
import type {
  AmcLiveAum,
  ComputedLiveAum,
  DhanStatus,
  HoldingLiveView,
  LiveAumSnapshot,
  PriceSource,
} from "./types";

const CURRENT_REPORT_PERIOD_KEY = "current_report_period";

interface HoldingRow {
  id: number;
  amcId: number;
  companyName: string;
  sector: string;
  mcapClassification: string | null;
  isin: string | null;
  isPriceable: boolean;
  marketValueCr: string;
  shares: string;
  weightPct: string | null;
}

interface InstrumentRow {
  isin: string;
  securityId: string;
  exchangeSegment: string;
}

export class NoDataImportedError extends Error {
  constructor() {
    super("No Excel file has been imported yet — upload one from /admin to get started.");
    this.name = "NoDataImportedError";
  }
}

async function getCurrentReportPeriod(): Promise<string> {
  const [row] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, CURRENT_REPORT_PERIOD_KEY));
  if (!row) throw new NoDataImportedError();
  return row.value;
}

// No per-ISIN price-history table exists to answer "was this stock live-
// priced on date Y" directly. Cheap proxy: isin_daily_price stores one row
// per (isin, date) regardless of source, and a genuinely live-traded stock's
// close moves at least slightly most days -- so counting consecutive
// identical stored prices walking back from the most recent date is a
// strong "stuck / suspended" signal. null = no price history at all yet
// (e.g. a brand-new listing).
//
// The streak is counted in Postgres -- one row back per ISIN -- rather than
// downloading every ISIN's full price history and walking it in JS: off
// hours every priced ISIN (~1,200) falls back to last close, and that
// history is ~200K rows. The streak is every row dated after the ISIN's most
// recent price that differs from its latest one (all rows if none differs).
// Batched at 500 ISINs per query: the Neon HTTP driver drops a single
// 1,000+-parameter IN list over slower connections.
export async function computeDaysUnchanged(isins: string[]): Promise<Map<string, number | null>> {
  const result = new Map<string, number | null>();
  if (isins.length === 0) return result;

  const BATCH_SIZE = 500;
  const batches: string[][] = [];
  for (let i = 0; i < isins.length; i += BATCH_SIZE) {
    batches.push(isins.slice(i, i + BATCH_SIZE));
  }

  const batchRows = await Promise.all(
    batches.map((batch) =>
      db.execute<{ isin: string; streak: number }>(sql`
        with latest as (
          select distinct on (isin) isin, price_inr
          from ${isinDailyPrice}
          where ${inArray(isinDailyPrice.isin, batch)}
          order by isin, snapshot_date desc
        ),
        last_change as (
          select l.isin, max(p.snapshot_date) as last_change_date
          from latest l
          join ${isinDailyPrice} p on p.isin = l.isin and p.price_inr <> l.price_inr
          group by l.isin
        )
        select l.isin, count(*)::int as streak
        from latest l
        join ${isinDailyPrice} p on p.isin = l.isin
        left join last_change c on c.isin = l.isin
        where c.last_change_date is null or p.snapshot_date > c.last_change_date
        group by l.isin
      `)
    )
  );

  const streakByIsin = new Map<string, number>();
  for (const { rows } of batchRows) {
    for (const r of rows) streakByIsin.set(r.isin, Number(r.streak));
  }
  for (const isin of isins) {
    result.set(isin, streakByIsin.get(isin) ?? null);
  }
  return result;
}

async function writeDailySnapshot(snapshot: LiveAumSnapshot): Promise<void> {
  try {
    const today = getIstDateString();
    await db
      .insert(liveAumDailySnapshot)
      .values(
        snapshot.amcs.map((amc) => ({
          amcId: amc.amcId,
          snapshotDate: today,
          reportPeriod: amc.reportPeriod,
          isCanonical: true,
          liveAumCr: String(amc.liveAumCr),
          reportedAumCr: String(amc.reportedAumCr),
          deltaCr: String(amc.deltaCr),
          deltaPct: String(amc.deltaPct),
        }))
      )
      // Overwrite (not onConflictDoNothing): today's row should track the
      // latest computation, not whichever one happened to run first. Without
      // this, an unlucky DHAN failure on the very first computation of the
      // day (e.g. a 429 right at market open) would permanently freeze that
      // day's chart point at the fallback-to-reported value, even though
      // every later computation that day succeeds normally. Past days are
      // untouched either way — a new snapshotDate starts a fresh row.
      // targetWhere matches this to the partial canonical index specifically
      // (the live cron always owns today's canonical row outright — a
      // comparison backfill can never reach today, see backfill.ts).
      .onConflictDoUpdate({
        target: [liveAumDailySnapshot.amcId, liveAumDailySnapshot.snapshotDate],
        targetWhere: sql`${liveAumDailySnapshot.isCanonical} = true`,
        set: {
          reportPeriod: sql`excluded.report_period`,
          liveAumCr: sql`excluded.live_aum_cr`,
          reportedAumCr: sql`excluded.reported_aum_cr`,
          deltaCr: sql`excluded.delta_cr`,
          deltaPct: sql`excluded.delta_pct`,
          computedAt: sql`now()`,
        },
      });
  } catch (err) {
    console.error("Failed to write daily live-AUM snapshot:", err);
  }
}

async function writeDailyIsinPrices(priceByIsin: Map<string, number>): Promise<void> {
  if (priceByIsin.size === 0) return;
  const today = getIstDateString();
  // Same overwrite-on-conflict reasoning as writeDailySnapshot: today's row
  // should track the latest computation, not freeze on the first one --
  // handled inside writeIsinDailyPriceRows' onConflictDoUpdate.
  await writeIsinDailyPriceRows(
    [...priceByIsin.entries()].map(([isin, priceInr]) => ({ isin, snapshotDate: today, priceInr }))
  );
}

// liveAumCr + (this period's own last-known net flow), flat -- a
// display-only estimate (see AmcLiveAum.flowAdjustedLiveAumCr in types.ts
// for why this must never be persisted into live_aum_daily_snapshot).
// Delegates the actual gap-boundary math to flowAdjustmentForDate so the
// Average AUM figures (history.ts's getAverageAumForRange) can never
// drift out of sync with this point-in-time estimate.
function computeFlowAdjustedLiveAum(liveAumCr: number, netFlowCr: number, reportPeriod: string): number | null {
  const adjustment = flowAdjustmentForDate(getIstDateString(), netFlowCr, reportPeriod);
  return adjustment === null ? null : liveAumCr + adjustment;
}

async function runComputation(forceRefresh: boolean): Promise<ComputedLiveAum> {
  const tradingDay = isTradingDay();
  // Whether to actually ask DHAN this run: during market hours on a trading
  // day, or a deliberate forced call (the 4:05 PM close-capture cron, or a
  // manual admin refresh) -- never organic traffic once the market's
  // closed, regardless of how stale the cache has gotten. See
  // msUntilNextMarketOpen's caller below for why the cache TTL alone can't
  // guarantee this -- it's in-memory and doesn't survive a serverless cold
  // start, so the actual fetch call site has to carry this gate itself.
  const shouldFetchLive = tradingDay && (isMarketOpen() || forceRefresh);
  const reportPeriod = await getCurrentReportPeriod();

  const periodRows = await db
    .select({
      amcId: amcPeriods.amcId,
      slug: amcs.slug,
      overviewName: amcs.overviewName,
      reportedAumCr: amcPeriods.reportedAumCr,
      residualPlugCr: amcPeriods.residualPlugCr,
    })
    .from(amcPeriods)
    .innerJoin(amcs, eq(amcPeriods.amcId, amcs.id))
    .where(eq(amcPeriods.reportPeriod, reportPeriod));

  // Both tables only change on an explicit admin action (workbook upload,
  // instrument sync) -- cached for STATIC_TABLE_CACHE_TTL_MS and invalidated
  // immediately by those two routes, so a full-table transfer happens at
  // most once every ~10 minutes instead of on every 45s poll. Also trimmed
  // to the columns actually used below (was a bare SELECT *).
  let holdingRows = getCachedHoldings<HoldingRow[]>(reportPeriod);
  if (!holdingRows) {
    holdingRows = await db
      .select({
        id: holdings.id,
        amcId: holdings.amcId,
        companyName: holdings.companyName,
        sector: holdings.sector,
        mcapClassification: holdings.mcapClassification,
        isin: holdings.isin,
        isPriceable: holdings.isPriceable,
        marketValueCr: holdings.marketValueCr,
        shares: holdings.shares,
        weightPct: holdings.weightPct,
      })
      .from(holdings)
      .where(eq(holdings.reportPeriod, reportPeriod));
    setCachedHoldings(reportPeriod, holdingRows);
  }

  let instrumentRows = getCachedInstrumentMap<InstrumentRow[]>();
  if (!instrumentRows) {
    instrumentRows = await db
      .select({
        isin: instrumentMap.isin,
        securityId: instrumentMap.securityId,
        exchangeSegment: instrumentMap.exchangeSegment,
      })
      .from(instrumentMap);
    setCachedInstrumentMap(instrumentRows);
  }

  const instrumentByIsin = new Map(instrumentRows.map((r) => [r.isin, r]));

  const priceableIsins = new Set<string>();
  for (const h of holdingRows) {
    if (h.isPriceable && h.isin) priceableIsins.add(h.isin);
  }

  const isinToKey = new Map<string, string>();
  const requests: LtpRequestItem[] = [];
  for (const isin of priceableIsins) {
    const mapping = instrumentByIsin.get(isin);
    if (!mapping) continue;
    const item: LtpRequestItem = {
      securityId: mapping.securityId,
      exchangeSegment: mapping.exchangeSegment as ExchangeSegment,
    };
    isinToKey.set(isin, segmentKey(item));
    requests.push(item);
  }

  // Nifty 50/500 benchmark rows (Overview table) ride along in this exact
  // same batch/pacing/cache cycle as every stock -- confirmed this doesn't
  // change chunk count (still comfortably under 2 chunks of
  // DHAN_MAX_INSTRUMENTS_PER_REQUEST). A prior design fetched these via a
  // second, independent fetchLtps call and repeatedly hit real production
  // issues (429s from the two calls landing in the same second, then a
  // failed attempt getting cached and stuck) -- folding them into the one
  // request DHAN's rate limit already has to be respected for eliminates
  // that whole class of bug rather than continuing to coordinate it.
  for (const key of INDEX_KEYS) {
    requests.push({ securityId: INDEX_SECURITY_IDS[key], exchangeSegment: "IDX_I" });
  }

  // Don't ask DHAN outside market hours (non-trading day, or a trading day
  // after close / before open) unless this is a deliberate forced call --
  // nothing can have moved since the last close, and polling anyway is how
  // this app previously ended up rate-limited (429s) over a weekend for no
  // benefit. See shouldFetchLive's comment above for the market-hours part.
  // fetchLtpsWithLease (not the raw fetchLtps) -- gates the call behind a
  // cross-instance Postgres lease so at most one concurrent Vercel instance
  // is ever mid-flight calling DHAN at a time (2026-08-06 incident: multiple
  // instances' independent in-memory caches expired close together and
  // together exceeded DHAN's real rate limit, even though each instance's
  // own request was internally well-paced).
  const ltpResult = shouldFetchLive
    ? await fetchLtpsWithLease(requests, forceRefresh)
    : { pricesBySecurityId: new Map<string, number>(), failedSecurityIds: new Set<string>() };

  // Extracted immediately, entirely independent of the AMC-holdings loop
  // below (which only ever looks up prices via each holding's own ISIN-
  // derived key -- these 2 index keys are invisible to it by construction,
  // so totalPriceable/distinctIsinInfo/etc. below are unaffected).
  const indexLiveLevels = Object.fromEntries(
    INDEX_KEYS.map((key) => [key, { liveLevelValue: null, oneDayChangePct: null } as { liveLevelValue: number | null; oneDayChangePct: number | null }])
  ) as Record<IndexKey, { liveLevelValue: number | null; oneDayChangePct: number | null }>;
  const indexRowsToWrite: { indexKey: IndexKey; snapshotDate: string; levelValue: number }[] = [];
  for (const key of INDEX_KEYS) {
    const price = ltpResult.pricesBySecurityId.get(`IDX_I:${INDEX_SECURITY_IDS[key]}`);
    if (price != null) {
      indexLiveLevels[key].liveLevelValue = price;
      indexRowsToWrite.push({ indexKey: key, snapshotDate: getIstDateString(), levelValue: price });
    }
  }
  const [foreignPrices, usdInrRate, previousIsinPrices, todayIsinPrices, shareAdjustmentsByIsin, previousIndexLevels, fallbackIndexLevels] =
    await Promise.all([
      getAllForeignPrices().catch(() => new Map<string, CachedForeignPrice>()),
      getCachedUsdInrRate().catch(() => null),
      getPreviousDayIsinPrices().catch(() => new Map<string, number>()),
      getTodayIsinPrices().catch(() => new Map<string, number>()),
      getActiveShareMultipliers(reportPeriod).catch(() => new Map<string, ShareAdjustment>()),
      getPreviousIndexLevels(getIstDateString()).catch(
        () => Object.fromEntries(INDEX_KEYS.map((key) => [key, null])) as Record<IndexKey, number | null>
      ),
      // Most recent known level at or before today (today's own earlier
      // capture if one exists, else the prior trading day's close) -- the
      // index equivalent of stocks' todayIsinPrices ?? previousIsinPrices
      // fallback, so a row freezes on a real number (e.g. after market
      // close, when shouldFetchLive is false and no fresh DHAN price ever
      // comes in) instead of going blank. Reuses getIndexLevelsAsOf as-is
      // (already built for the Hist. Live AUM display) rather than a new
      // query -- lte(date) naturally covers both cases in one call.
      getIndexLevelsAsOf(getIstDateString()).catch(
        () => Object.fromEntries(INDEX_KEYS.map((key) => [key, null])) as Record<IndexKey, number | null>
      ),
    ]);
  const todayDateStr = getIstDateString();

  for (const key of INDEX_KEYS) {
    if (indexLiveLevels[key].liveLevelValue === null) {
      indexLiveLevels[key].liveLevelValue = fallbackIndexLevels[key];
    }
    const live = indexLiveLevels[key].liveLevelValue;
    const prior = previousIndexLevels[key];
    if (live !== null && prior !== null && prior !== 0) {
      indexLiveLevels[key].oneDayChangePct = live / prior - 1;
    }
  }

  // Whether today's session has genuinely produced any data yet -- true
  // once we're either actively fetching live (market hours, or the 4:05 PM
  // close-capture cron) or a capture already happened earlier today
  // (todayIsinPrices non-empty, e.g. an evening visit after that cron
  // already ran). Guards both the "as of" date label below and the
  // persistence gate further down: a bare `tradingDay` check only asks "is
  // today's calendar date a weekday/non-holiday," not "has today's session
  // actually happened yet" -- before market open (e.g. 1 AM, after the
  // calendar day has already rolled over but hours before the 9:15 AM
  // open), that alone is true while every price on screen is still
  // yesterday's close carried forward, which would otherwise both mislabel
  // it "as of <today>" and persist a premature same-day snapshot built from
  // nothing but yesterday's numbers.
  const haveTodayData = shouldFetchLive || todayIsinPrices.size > 0;

  const holdingsByAmcId = new Map<number, HoldingLiveView[]>();
  const amcResults: AmcLiveAum[] = [];
  let totalFailed = 0;
  let totalPriceable = 0;

  // De-duplicated by ISIN across every AMC, for industry-wide totals — a
  // stock held by 50 of 56 AMCs is one distinct holding, not 50. Live-pricing
  // outcome is the same regardless of which AMC holds it, since pricing is
  // fetched once per ISIN and reused everywhere it appears (see priceableIsins
  // above), so "first write wins" here is never actually a conflict in practice.
  const distinctIsinInfo = new Map<string, { isLive: boolean }>();
  // Distinct ISINs that got NO live price this run despite having a stored
  // prior price (priceSource "last_close") -- i.e. they WERE being priced
  // successfully before but aren't now. This is the live-coverage-regression
  // signal the freshness badge warns on; deterministic per ISIN for the same
  // reason as distinctIsinInfo above. Company name is carried alongside so
  // the Overview banner can name the actual stocks instead of just a count
  // -- first-write-wins per ISIN, same tolerance as distinctIsinInfo (an
  // ISIN's company name is consistent across the AMCs holding it in
  // practice, so which AMC's row "wins" doesn't matter here).
  const distinctLastCloseIsins = new Set<string>();
  const lastCloseCompanyNameByIsin = new Map<string, string>();
  // Today's live price per ISIN, deduplicated the same way — written once to
  // isin_daily_price after the loop, seeding tomorrow's "1 Day Change" column.
  const todayPriceByIsin = new Map<string, number>();
  // Distinct debt/repo instruments industry-wide, matching each AMC page's
  // "Bank Debt & Repo" card classification (not just isDebtInstrument's
  // narrower G-Sec/dated-CD/CP set). Kept separate from distinctIsinInfo
  // because repo/cash line items (TREPS, Call Money, CBLO, ...) have no ISIN
  // and aren't shared securities across AMCs the way a stock ISIN is — each
  // AMC's own repo position is deduped by its (generic, shared) company name
  // instead, not folded into the ISIN-keyed "distinct holdings" count.
  const distinctDebtRepoKeys = new Set<string>();
  // Distinct ISINs with an active auto-detected split/bonus adjustment this
  // run — dedup by ISIN industry-wide, same first-write-wins tolerance as
  // the other maps above (the adjustment is a security-level fact, identical
  // regardless of which AMC's row populates it first). Feeds the Overview
  // page's visible/reversible disclosure trace.
  const distinctShareAdjustmentByIsin = new Map<
    string,
    { companyName: string } & ShareAdjustment
  >();

  for (const period of periodRows) {
    const amcHoldingRows = holdingRows.filter((h) => h.amcId === period.amcId);
    const holdingViews: HoldingLiveView[] = [];
    let stalePricedCount = 0;
    let livePricedCount = 0;
    let debtInstrumentCount = 0;
    let liveHoldingsSumCr = 0;
    let cashEquivalentCr = 0;
    let bankDebtRepoCr = 0;
    // Same keying as distinctIsinInfo/distinctDebtRepoKeys below, scoped to
    // just this AMC -- lets the client union these across whatever subset of
    // AMCs is currently shown, instead of only ever seeing the fixed
    // industry-wide distinct counts.
    const amcHoldingIsins = new Set<string>();
    const amcDebtKeys = new Set<string>();
    const amcLivePricedIsins = new Set<string>();

    for (const h of amcHoldingRows) {
      const reportedMarketValueCr = Number(h.marketValueCr);
      let priceSource: PriceSource;
      let liveMarketValueCr: number;
      let livePriceInr: number | null = null;

      // Auto-detected split/bonus correction (see split-detection.ts) --
      // holdings.shares itself is never mutated (stays the raw, auditable
      // reported figure); this is a read-time multiplier applied only to the
      // live computation below, so a stale pre-split share count doesn't get
      // multiplied against a post-split price.
      const shareAdjustment = h.isin ? shareAdjustmentsByIsin.get(h.isin) : undefined;
      const effectiveShares = shareAdjustment ? Number(h.shares) * shareAdjustment.multiplier : Number(h.shares);

      const isDebtOrRepo = isBankDebtOrRepo(h.sector, h.companyName);
      if (isDebtOrRepo) {
        debtInstrumentCount++;
        const debtKey = h.isin ?? h.companyName.trim().toLowerCase();
        distinctDebtRepoKeys.add(debtKey);
        amcDebtKeys.add(debtKey);
      }

      if (h.isPriceable && h.isin) {
        totalPriceable++;
        const key = isinToKey.get(h.isin);
        const price = key ? ltpResult.pricesBySecurityId.get(key) : undefined;
        if (price !== undefined) {
          priceSource = "live";
          livePriceInr = price;
          liveMarketValueCr = (price * effectiveShares) / CRORE;
          livePricedCount++;
        } else {
          // DHAN didn't give us a live price for this one -- whether because
          // we didn't ask (market closed, non-forced) or asked and failed
          // (expired token, rate limit, network error). Prefer today's own
          // already-recorded price (e.g. from the 4:05 PM close-capture
          // cron) over yesterday's close, so an off-hours recomputation
          // reproduces today's actual close instead of regressing to
          // yesterday's; only fall all the way back to reportedMarketValueCr
          // if this ISIN has never been priced at all.
          const lastKnownPrice = todayIsinPrices.get(h.isin) ?? previousIsinPrices.get(h.isin);
          if (lastKnownPrice !== undefined) {
            priceSource = "last_close";
            livePriceInr = lastKnownPrice;
            liveMarketValueCr = (lastKnownPrice * effectiveShares) / CRORE;
            livePricedCount++;
          } else {
            priceSource = "stale_fallback";
            liveMarketValueCr = reportedMarketValueCr;
            stalePricedCount++;
          }
        }
      } else if (h.isin && isUsListedEquityIsin(h.isin)) {
        // US-listed equity: priced via Finnhub (daily-cached, see foreign-pricing.ts)
        // + USD/INR conversion, independent of DHAN's health.
        // Tiered by how long ago the refresh job last ran (see
        // foreign-price-age.ts): a stale quote is still used but labelled,
        // an expired one (or expired FX) falls back to the reported value.
        const cached = foreignPrices.get(h.isin);
        const ageTier = cached
          ? worseTier(
              classifyForeignPriceAge(calendarDaysBetween(cached.asOfDate, todayDateStr)),
              usdInrRate?.asOfDate ? classifyForeignPriceAge(calendarDaysBetween(usdInrRate.asOfDate, todayDateStr)) : "fresh"
            )
          : "expired";
        if (cached && usdInrRate !== null && ageTier !== "expired") {
          const priceInr = cached.priceUsd * usdInrRate.rate;
          priceSource = ageTier === "stale" ? "foreign_stale" : "foreign_live";
          livePriceInr = priceInr;
          liveMarketValueCr = (priceInr * effectiveShares) / CRORE;
          livePricedCount++;
        } else {
          priceSource = "stale_fallback";
          liveMarketValueCr = reportedMarketValueCr;
          stalePricedCount++;
        }
      } else {
        priceSource = "not_priceable";
        liveMarketValueCr = reportedMarketValueCr;
      }

      if (isDebtOrRepo) bankDebtRepoCr += liveMarketValueCr;
      if (isCashEquivalent(h.companyName)) cashEquivalentCr += liveMarketValueCr;

      if (h.isin) {
        const isLive =
          priceSource === "live" || priceSource === "foreign_live" || priceSource === "foreign_stale" || priceSource === "last_close";
        amcHoldingIsins.add(h.isin);
        if (isLive) amcLivePricedIsins.add(h.isin);
        // leaseSkipped: this run never actually asked DHAN (another
        // instance held the fetch lease) -- every holding necessarily
        // resolves to last_close this cycle, which would otherwise flood
        // distinctLastCloseCount/lastCloseStocks and falsely alarm the
        // Overview banner ("N stocks lost live pricing") over a routine,
        // benign skip rather than a genuine DHAN problem.
        if (priceSource === "last_close" && !ltpResult.leaseSkipped) {
          distinctLastCloseIsins.add(h.isin);
          if (!lastCloseCompanyNameByIsin.has(h.isin)) lastCloseCompanyNameByIsin.set(h.isin, h.companyName);
        }
        const existing = distinctIsinInfo.get(h.isin);
        distinctIsinInfo.set(h.isin, {
          isLive: (existing?.isLive ?? false) || isLive,
        });
        if (livePriceInr !== null) todayPriceByIsin.set(h.isin, livePriceInr);
        if (shareAdjustment && !distinctShareAdjustmentByIsin.has(h.isin)) {
          distinctShareAdjustmentByIsin.set(h.isin, { companyName: h.companyName, ...shareAdjustment });
        }
      }

      const previousClosePriceInr = h.isin ? (previousIsinPrices.get(h.isin) ?? null) : null;
      // On the exact day a split is first detected, previousClosePriceInr is
      // still pre-split while livePriceInr is already post-split -- comparing
      // them (even after correcting effectiveShares) would reproduce the same
      // bug on "1D Change"/"1D MTM" instead of fixing it. Null both out for
      // just that one day; every day after, previousClosePriceInr is already
      // post-split too and the comparison is meaningful again.
      const isSplitBoundaryDay = shareAdjustment?.firstDetectedOn === todayDateStr;
      const oneDayChangePct =
        !isSplitBoundaryDay && livePriceInr !== null && previousClosePriceInr !== null && previousClosePriceInr !== 0
          ? (livePriceInr - previousClosePriceInr) / previousClosePriceInr
          : null;
      // Rupee-crore version of the same movement -- computed directly from
      // the price delta rather than back-derived from oneDayChangePct, so
      // it doesn't inherit that computation's floating-point round-trip or
      // need a "-1" edge-case guard. Powers the Holdings table's "1D MTM"
      // column.
      const oneDayChangeCr =
        !isSplitBoundaryDay && livePriceInr !== null && previousClosePriceInr !== null
          ? ((livePriceInr - previousClosePriceInr) * effectiveShares) / CRORE
          : null;

      liveHoldingsSumCr += liveMarketValueCr;
      holdingViews.push({
        id: h.id,
        companyName: h.companyName,
        isin: h.isin,
        sector: h.sector,
        mcapClassification: h.mcapClassification,
        shares: Number(h.shares),
        weightPct: Number(h.weightPct ?? 0),
        previousClosePriceInr,
        oneDayChangePct,
        oneDayChangeCr,
        reportedMarketValueCr,
        livePriceInr,
        liveMarketValueCr,
        priceSource,
        shareAdjustment: shareAdjustment ?? null,
      });
    }

    holdingsByAmcId.set(period.amcId, holdingViews);

    const residualPlugCr = Number(period.residualPlugCr);
    const reportedAumCr = Number(period.reportedAumCr);
    const liveAumCr = liveHoldingsSumCr + residualPlugCr;
    const deltaCr = liveAumCr - reportedAumCr;
    const deltaPct = reportedAumCr !== 0 ? deltaCr / reportedAumCr : 0;

    totalFailed += stalePricedCount;

    amcResults.push({
      amcId: period.amcId,
      slug: period.slug,
      overviewName: period.overviewName,
      reportPeriod,
      reportedAumCr,
      liveAumCr,
      deltaCr,
      deltaPct,
      residualPlugCr,
      holdingsCount: amcHoldingRows.length,
      debtInstrumentCount,
      livePricedCount,
      stalePricedCount,
      distinctHoldingIsins: [...amcHoldingIsins],
      distinctDebtKeys: [...amcDebtKeys],
      distinctLivePricedIsins: [...amcLivePricedIsins],
      cashEquivalentCr,
      bankDebtRepoCr,
      avgLiveAumCr: null,
      avgVsReportedPct: null,
      avgWindowDays: 0,
      avgLiveAumCr90d: null,
      avgLiveAumCr90dFlowAdjusted: null,
      avgLiveAumCrPrev90d: null,
      previousDayLiveAumCr: null,
      previousDaySnapshotDate: null,
      oneDayChangePct: null,
      netFlowCr: null,
      netFlowPct: null,
      netFlowIsManual: false,
      netFlowPriorPeriod: null,
      netFlowPriorPeriodReportedAumCr: null,
      netFlowBaselineCr: null,
      flowAdjustedLiveAumCr: null,
    });
  }

  // Based on holding-level outcomes, not requests.length — a holding can be
  // priceable-but-unpriced because its ISIN has no instrument_map entry yet
  // (needs a sync) even when zero DHAN requests were ever attempted, which
  // is just as much a "not working" state as a failed API call.
  let dhanStatus: DhanStatus;
  if (!shouldFetchLive || ltpResult.leaseSkipped) {
    // We deliberately didn't ask DHAN anything -- non-trading day, a
    // trading day outside market hours and not a forced call, OR another
    // instance held the cross-instance fetch lease this cycle (a routine
    // skip, not a DHAN problem -- see dhan-lease.ts). None of these are a
    // problem to report, unlike a genuine failure during an attempted
    // fetch (handled below, unchanged), which still needs to alert the
    // admin to refresh the token.
    dhanStatus = "ok";
  } else if (totalPriceable === 0) {
    dhanStatus = "ok";
  } else if (ltpResult.pricesBySecurityId.size === 0) {
    dhanStatus = "unavailable";
  } else if (ltpResult.failedSecurityIds.size > 0 || totalFailed > 0) {
    dhanStatus = "degraded";
  } else {
    dhanStatus = "ok";
  }

  const shareAdjustments = [...distinctShareAdjustmentByIsin.entries()]
    .map(([isin, adj]) => ({
      isin,
      companyName: adj.companyName,
      reportPeriod,
      multiplier: adj.multiplier,
      firstDetectedOn: adj.firstDetectedOn,
      priceBeforeInr: adj.lastPriceBeforeInr,
      priceAfterInr: adj.lastPriceAfterInr,
    }))
    .sort((a, b) => a.companyName.localeCompare(b.companyName));

  const distinctDebtInstrumentCount = distinctDebtRepoKeys.size;
  let distinctLivePricedCount = 0;
  for (const info of distinctIsinInfo.values()) {
    if (info.isLive) distinctLivePricedCount++;
  }
  const lastCloseIsins = [...lastCloseCompanyNameByIsin.keys()];
  const [daysUnchangedByIsin, mutedIsins] = await Promise.all([
    computeDaysUnchanged(lastCloseIsins),
    getMutedIsins(lastCloseIsins),
  ]);
  const lastCloseStocks = [...lastCloseCompanyNameByIsin.entries()]
    .map(([isin, companyName]) => ({
      isin,
      companyName,
      daysUnchanged: daysUnchangedByIsin.get(isin) ?? null,
      autoMuted: mutedIsins.has(isin),
      muteReason: mutedIsins.get(isin) ?? null,
    }))
    .sort((a, b) => a.companyName.localeCompare(b.companyName));
  const activeLastCloseIsins = lastCloseStocks.filter((s) => !s.autoMuted).map((s) => s.isin);
  const dismissedIsins = activeLastCloseIsins.length > 0 ? await getDismissedIsinsForToday() : new Set<string>();
  const lastCloseDismissedToday =
    activeLastCloseIsins.length > 0 && activeLastCloseIsins.every((isin) => dismissedIsins.has(isin));

  const snapshot: LiveAumSnapshot = {
    amcs: amcResults,
    totalLiveAumCr: amcResults.reduce((sum, a) => sum + a.liveAumCr, 0),
    totalReportedAumCr: amcResults.reduce((sum, a) => sum + a.reportedAumCr, 0),
    // Cash + liquid debt (repo/CDs/CPs/G-Secs) across every AMC -- both
    // already computed per-AMC above, this is just their industry-wide sum,
    // no new query. Powers the Overview "Industry Cash & Liquid Debt" card.
    industryCashDebtCr: amcResults.reduce((sum, a) => sum + a.cashEquivalentCr + a.bankDebtRepoCr, 0),
    reportPeriod,
    computedAt: new Date().toISOString(),
    dhanStatus,
    dhanErrorDetail: ltpResult.apiError ?? null,
    dhanFetchSkipped: !shouldFetchLive || ltpResult.leaseSkipped === true,
    distinctHoldingsCount: distinctIsinInfo.size,
    distinctDebtInstrumentCount,
    distinctLivePricedCount,
    distinctLastCloseCount: distinctLastCloseIsins.size,
    lastCloseStocks,
    lastCloseDismissedToday,
    shareAdjustments,
    priceAsOfDate: tradingDay && haveTodayData ? getIstDateString() : lastTradingDayIstString(),
    // Deliberately isMarketOpen(), not shouldFetchLive/tradingDay: this
    // drives the frontend's "live ticking price" framing (FreshnessBadge).
    // The 4:05 PM close-capture cron is a genuine forced DHAN fetch, but by
    // then the market's already closed and the price can't move again
    // until next open -- tying this to the fetch outcome would show a
    // ticking clock that then falsely goes "stale" a few minutes later and
    // stays that way for hours. Tying it to the market's actual state means
    // the badge reads "Prices as of <date> close" immediately, and the
    // stale-quote / lost-live-pricing warnings (both gated on this field)
    // stay correctly silent all evening.
    pricesAreLive: isMarketOpen(),
    indexLiveLevels,
  };

  // Skip persisting on non-trading days (weekend/holiday), and skip it
  // before today's session has produced any real data yet (see
  // haveTodayData's comment above) — the computation above still runs and
  // is still returned/cached so visitors see a live-ish figure (naturally
  // held over from the last trading day's prices), it just doesn't get
  // written as a new dated row until there's something genuine to write.
  // Without the trading-day half, both the cron (which fires daily
  // regardless of weekday) and any live page/API visit (force-dynamic pages
  // re-run this on every cache miss) would otherwise write a spurious
  // snapshot for Saturdays/Sundays/holidays; without the haveTodayData half,
  // an early-morning visitor before market open would prematurely persist a
  // "today" snapshot built from nothing but yesterday's carried-forward
  // prices, hours before today's real close exists.
  if (tradingDay && haveTodayData) {
    await Promise.all([
      writeDailySnapshot(snapshot),
      writeDailyIsinPrices(todayPriceByIsin),
      indexRowsToWrite.length > 0 ? writeIndexDailyLevelRows(indexRowsToWrite) : Promise.resolve(),
    ]);
  }

  const [averages, previousDay, netFlows, gapFlows, rolling90] = await Promise.all([
    getAverageAumSinceReport(reportPeriod).catch(() => new Map()),
    getPreviousDayLiveAum().catch(() => new Map()),
    getEffectiveNetFlowForPeriod(reportPeriod).catch(() => new Map()),
    getGapFlowForPeriod(reportPeriod).catch(() => new Map<number, GapFlow>()),
    getRolling90DayAverages(reportPeriod).catch(() => null),
  ]);
  if (rolling90) {
    snapshot.last90Start = rolling90.last90Start;
    snapshot.last90End = rolling90.last90End;
    snapshot.prev90Start = rolling90.prev90Start;
    snapshot.prev90End = rolling90.prev90End;
  }
  for (const amc of amcResults) {
    const avg = averages.get(amc.amcId);
    if (avg) {
      amc.avgLiveAumCr = avg.avgLiveAumCr;
      amc.avgWindowDays = avg.daysCount;
      amc.avgVsReportedPct = amc.reportedAumCr !== 0 ? avg.avgLiveAumCr / amc.reportedAumCr - 1 : null;
    }

    if (rolling90) {
      const last90 = rolling90.last90ByAmcId.get(amc.amcId);
      if (last90) {
        amc.avgLiveAumCr90d = last90.avgLiveAumCr;
        amc.avgLiveAumCr90dFlowAdjusted = last90.avgFlowAdjustedLiveAumCr;
      }
      const prev90 = rolling90.prev90ByAmcId.get(amc.amcId);
      if (prev90) amc.avgLiveAumCrPrev90d = prev90.avgLiveAumCr;
    }

    const prev = previousDay.get(amc.amcId);
    if (prev) {
      if (tradingDay) {
        amc.previousDayLiveAumCr = prev.liveAumCr;
        amc.previousDaySnapshotDate = prev.snapshotDate;
        amc.oneDayChangePct = prev.liveAumCr !== 0 ? (amc.liveAumCr - prev.liveAumCr) / prev.liveAumCr : null;
      } else {
        // Frozen day: today's figure is definitionally a repeat of the last
        // trading day's. Force a clean 0% rather than trust this run's
        // recomputed liveAumCr to exactly match the persisted prior-day row
        // — it won't, if any one holding was individually stale_fallback
        // specifically on that prior day (previousIsinPrices would then skip
        // past it to an even earlier price for that ISIN, while every other
        // holding here correctly uses the prior day's), which would produce
        // a spurious tiny nonzero "change" on a day nothing actually moved.
        amc.previousDayLiveAumCr = amc.liveAumCr;
        amc.previousDaySnapshotDate = snapshot.priceAsOfDate;
        amc.oneDayChangePct = 0;
      }
    }

    const netFlow = netFlows.get(amc.amcId);
    if (netFlow) {
      amc.netFlowCr = netFlow.netFlowCr;
      amc.netFlowPct = netFlow.netFlowPct;
      amc.netFlowIsManual = netFlow.netFlowIsManual;
      amc.netFlowPriorPeriod = netFlow.priorPeriod;
      amc.netFlowPriorPeriodReportedAumCr = netFlow.priorPeriodReportedAumCr;
      amc.netFlowBaselineCr = netFlow.baselineCr;
    }
    // The toggle's own flow (SCORE for the 8 AMCs it covers, else the
    // estimate above) -- see getGapFlowForPeriod.
    const gapFlow = gapFlows.get(amc.amcId);
    if (gapFlow) {
      amc.gapFlowCr = gapFlow.netFlowCr;
      amc.gapFlowSource = gapFlow.source;
      amc.gapFlowScoreTo = gapFlow.scoreTo;
      amc.flowAdjustedLiveAumCr = computeFlowAdjustedLiveAum(amc.liveAumCr, gapFlow.netFlowCr, reportPeriod);
    }
  }

  return { snapshot, holdingsByAmcId };
}

// Singleflight: dedupes concurrent cache-miss/forceRefresh callers within one
// warm serverless instance so they share one runComputation() (and therefore
// one DHAN LTP fetch cycle) instead of each independently bursting past
// DHAN's 1 req/sec limit. A forceRefresh caller intentionally joins an
// in-flight computation rather than starting a second one — it started at or
// after this call, so its result is fresh by definition. Does NOT dedupe
// across separate serverless instances (see cache.ts's upgrade-path comment);
// every current caller awaits this inside try/catch, so a rejection is always
// handled — a future fire-and-forget caller could trigger an unhandled
// rejection warning even when other joiners did handle it.
let inFlightComputation: Promise<ComputedLiveAum> | null = null;

async function getOrCompute(forceRefresh: boolean | undefined): Promise<ComputedLiveAum> {
  const reportPeriod = await getCurrentReportPeriod();

  if (!forceRefresh) {
    const cached = getCachedLiveAum(reportPeriod);
    if (cached) return cached;
  }

  if (inFlightComputation) return inFlightComputation;

  inFlightComputation = runComputation(Boolean(forceRefresh))
    .then((fresh) => {
      // Outside market hours (evening/night on a trading day, or any
      // non-trading day) the price can't have moved, so the result is
      // cached far longer -- see OFF_HOURS_CACHE_TTL_MS's comment. Capped at
      // msUntilNextMarketOpen() so a computation made shortly before the
      // open (e.g. an 8:45am pre-market check) can never stay cached past
      // the moment trading actually resumes -- getCachedLiveAum only checks
      // the expiry timestamp, it never re-evaluates isMarketOpen() on read,
      // so without this cap the flat off-hours TTL alone could otherwise
      // bleed a stale snapshot deep into the trading session. A forceRefresh
      // call (the cron, or a manual ?refresh=1) always bypasses the cache
      // read regardless of TTL, so this never blocks a deliberate refresh,
      // only redundant organic/poll traffic in between.
      setCachedLiveAum(fresh, isMarketOpen() ? LIVE_AUM_CACHE_TTL_MS : Math.min(OFF_HOURS_CACHE_TTL_MS, msUntilNextMarketOpen()));
      return fresh;
    })
    .finally(() => {
      inFlightComputation = null;
    });

  return inFlightComputation;
}

export async function computeLiveAum(options?: { forceRefresh?: boolean }): Promise<LiveAumSnapshot> {
  const result = await getOrCompute(options?.forceRefresh);
  return result.snapshot;
}

/**
 * Adds each selected AMC's point-in-time Gold+Silver AUM onto today's Live
 * AUM (and recomputes 1D Change from blended today vs. blended yesterday) --
 * the "blend Gold/Silver into Equity AUM" toggle's live-mode counterpart to
 * blendGoldSilverIntoHistory (history.ts), which only covers historical
 * series. Deliberately a POST-processing step over computeLiveAum's return
 * value, never folded into runComputation/getOrCompute itself: that result
 * is shared, in-memory cached across every caller regardless of their own
 * blend selection, so mutating its amcs array in place here would leak one
 * caller's blended figures into every other concurrent/subsequent caller
 * until the cache naturally expired. Returns a new snapshot object (and new
 * AmcLiveAum objects for the blended AMCs only) -- the cached object itself,
 * and every other AMC's entry, are never touched.
 *
 * Uses each AMC's own previousDaySnapshotDate (set once, inside
 * runComputation, at the same time previousDayLiveAumCr/oneDayChangePct
 * were computed) rather than a fresh getPreviousDayLiveAum() call here --
 * this snapshot can be served from cache well after it was computed (the
 * off-hours TTL can run up to msUntilNextMarketOpen()), so a fresh "what
 * was yesterday" lookup can disagree with what the cached figures actually
 * reflect once an IST midnight has passed in between, silently combining
 * an equity base from one date with a Gold/Silver figure from another --
 * confirmed to flip the sign of a blended AMC's displayed 1D Change on
 * exactly that kind of night.
 */
export async function applyGoldSilverBlendToLiveSnapshot(
  snapshot: LiveAumSnapshot,
  blendGoldSilverAmcIds: number[]
): Promise<LiveAumSnapshot> {
  const toBlend = blendGoldSilverAmcIds.filter((id) => snapshot.amcs.some((a) => a.amcId === id));
  if (toBlend.length === 0) return snapshot;

  const todayDate = snapshot.priceAsOfDate;

  let minDate = todayDate;
  for (const amcId of toBlend) {
    const amc = snapshot.amcs.find((a) => a.amcId === amcId);
    if (amc?.previousDaySnapshotDate && amc.previousDaySnapshotDate < minDate) minDate = amc.previousDaySnapshotDate;
  }
  const goldSilverByAmcId = await getEtfDailyAumByAmcIds(toBlend, minDate, todayDate);

  const blendSet = new Set(toBlend);
  const amcs = snapshot.amcs.map((amc) => {
    if (!blendSet.has(amc.amcId)) return amc;
    const series = goldSilverByAmcId.get(amc.amcId);
    const extraToday = getGoldSilverAumOnOrBefore(series, todayDate);
    const liveAumCr = amc.liveAumCr + extraToday;
    const flowAdjustedLiveAumCr = amc.flowAdjustedLiveAumCr != null ? amc.flowAdjustedLiveAumCr + extraToday : null;

    let previousDayLiveAumCr = amc.previousDayLiveAumCr;
    let oneDayChangePct = amc.oneDayChangePct;
    if (amc.previousDaySnapshotDate && amc.previousDayLiveAumCr != null) {
      const extraYesterday = getGoldSilverAumOnOrBefore(series, amc.previousDaySnapshotDate);
      previousDayLiveAumCr = amc.previousDayLiveAumCr + extraYesterday;
      oneDayChangePct = previousDayLiveAumCr !== 0 ? (liveAumCr - previousDayLiveAumCr) / previousDayLiveAumCr : null;
    }

    return { ...amc, liveAumCr, flowAdjustedLiveAumCr, previousDayLiveAumCr, oneDayChangePct };
  });

  return { ...snapshot, amcs, totalLiveAumCr: amcs.reduce((sum, a) => sum + a.liveAumCr, 0) };
}

export async function computeLiveAumForAmc(
  slug: string,
  options?: { forceRefresh?: boolean }
): Promise<{
  amc: AmcLiveAum;
  holdings: HoldingLiveView[];
  computedAt: string;
  priceAsOfDate: string;
  pricesAreLive: boolean;
} | null> {
  const result = await getOrCompute(options?.forceRefresh);
  const amc = result.snapshot.amcs.find((a) => a.slug === slug);
  if (!amc) return null;
  const holdingViews = result.holdingsByAmcId.get(amc.amcId) ?? [];
  return {
    amc,
    holdings: holdingViews,
    computedAt: result.snapshot.computedAt,
    priceAsOfDate: result.snapshot.priceAsOfDate,
    pricesAreLive: result.snapshot.pricesAreLive,
  };
}

// Multi-AMC version of computeLiveAumForAmc, for the "Compare AMCs" tab --
// shares the exact same getOrCompute() singleflight/TTL cache as every other
// live-AUM read, so comparing 2-5 AMCs triggers zero extra DHAN calls beyond
// whatever the first visitor of the day already paid for. Returns one entry
// per requested slug, in the same order, `null` for any slug not found
// (caller decides how to surface that, matching computeLiveAumForAmc's own
// null-for-not-found convention rather than throwing).
export async function computeLiveAumForAmcs(
  slugs: string[],
  options?: { forceRefresh?: boolean }
): Promise<Array<{ amc: AmcLiveAum; holdings: HoldingLiveView[] } | null>> {
  const result = await getOrCompute(options?.forceRefresh);
  return slugs.map((slug) => {
    const amc = result.snapshot.amcs.find((a) => a.slug === slug);
    if (!amc) return null;
    return { amc, holdings: result.holdingsByAmcId.get(amc.amcId) ?? [] };
  });
}
