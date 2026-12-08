import type { IndexKey } from "../dhan/indices";

// "last_close" = DHAN didn't provide a live price (market closed, expired
// token, rate limit, ...) but we have a known good price from the most
// recent successful pricing of this ISIN, so it's used instead of falling
// all the way back to the stale reported value.
export type PriceSource = "live" | "foreign_live" | "foreign_stale" | "last_close" | "not_priceable" | "stale_fallback";

export interface HoldingLiveView {
  id: number;
  companyName: string;
  isin: string | null;
  sector: string;
  mcapClassification: string | null;
  shares: number;
  weightPct: number;
  reportedMarketValueCr: number;
  livePriceInr: number | null;
  liveMarketValueCr: number;
  priceSource: PriceSource;
  // Most recent prior day's closing price for this ISIN, and the % change
  // from it to today's livePriceInr — null if never priced before (new
  // listing, or this ISIN has no live price today either). Value % change
  // equals price % change since shares are constant between report periods.
  previousClosePriceInr: number | null;
  oneDayChangePct: number | null;
  // Same movement expressed as an absolute Rupee-crore value change
  // ((livePriceInr - previousClosePriceInr) * shares), not just a
  // percentage -- powers the Holdings table's "1D MTM" column.
  oneDayChangeCr: number | null;
  // Auto-detected split/bonus correction applied to `shares` at live-compute
  // read time (see split-detection.ts/share-adjustments.ts) -- null/absent
  // when no adjustment is active. Optional: only compute-live-aum.ts
  // currently populates it (amc-as-of.ts/backfill.ts's point-in-time
  // reconstructions don't yet -- a deliberately deferred scope decision, see
  // the stock-split-detection plan).
  shareAdjustment?: {
    multiplier: number;
    firstDetectedOn: string;
    lastPriceBeforeInr: number;
    lastPriceAfterInr: number;
  } | null;
}

export interface AmcLiveAum {
  amcId: number;
  slug: string;
  overviewName: string;
  reportPeriod: string;
  reportedAumCr: number;
  liveAumCr: number;
  deltaCr: number;
  deltaPct: number;
  residualPlugCr: number;
  holdingsCount: number;
  debtInstrumentCount: number;
  livePricedCount: number;
  stalePricedCount: number;
  // Identifying keys behind holdingsCount/debtInstrumentCount/livePricedCount,
  // for computing a de-duplicated count across an arbitrary subset of AMCs
  // client-side (e.g. the Overview table's "Total (Top N)" row) the same way
  // LiveAumSnapshot's distinctHoldingsCount etc. do industry-wide -- a stock
  // held by several of the shown AMCs should count once, not once per AMC.
  distinctHoldingIsins: string[];
  distinctDebtKeys: string[];
  distinctLivePricedIsins: string[];
  // Live value of this AMC's cash/repo/debt line items (isCashEquivalent /
  // isBankDebtOrRepo) -- always equal to their reported value in practice,
  // since these instrument types are never DHAN-priceable. Powers both the
  // AMC detail page's cards and the Cash Holdings page's "Computed" column,
  // so both stay consistent with a single classification pass.
  cashEquivalentCr: number;
  bankDebtRepoCr: number;
  avgLiveAumCr: number | null;
  avgVsReportedPct: number | null;
  avgWindowDays: number;
  // Fixed rolling-90-calendar-day averages (last 90 days, and the 90 days
  // before that) -- unlike avgLiveAumCr above (anchored to the current
  // report period's month-end), these two are a constant-width window that
  // slides forward every day. Powers the Overview page's "Average Industry
  // Equity AUM (last 90 days)" summary card; null until this AMC has at
  // least one canonical snapshot in the respective window.
  avgLiveAumCr90d: number | null;
  avgLiveAumCrPrev90d: number | null;
  // avgLiveAumCr90d's flat-add-on sibling (see flowAdjustedLiveAumCr below
  // and getAverageAumForRange's flowCtx) -- the "Incl. Est. Flow" toggle's
  // version of the 90-day card's headline figure. No flow-adjusted sibling
  // for avgLiveAumCrPrev90d: that window is the card's comparison baseline,
  // which stays on the pure MTM series regardless of the toggle, same
  // "badge stays anchored" precedent as flowAdjustedLiveAumCr's own delta
  // badge.
  avgLiveAumCr90dFlowAdjusted: number | null;
  // Overview table-only fields, populated client-side by amc-grid.tsx's
  // adjustedAmcs overlay (never by computeLiveAum/computeOverviewAsOf) --
  // optional so every other AmcLiveAum construction site is unaffected.
  // currentQuarterAvgLiveAumCr: average daily Live AUM over the "Avg Live
  // AUM" column's window (default: current fiscal quarter to date).
  // avgAumQoQChangePct: currentQuarterAvgLiveAumCr / avgLiveAumCr - 1,
  // wherever avgLiveAumCr currently resolves to (default or overridden).
  currentQuarterAvgLiveAumCr?: number | null;
  avgAumQoQChangePct?: number | null;
  // Flat-add-on siblings of avgLiveAumCr/currentQuarterAvgLiveAumCr above,
  // from OverviewAdjustments' avgAumByAmcId/currentAvgAumByAmcId -- null
  // whenever no net-flow estimate exists for this AMC yet, same
  // fallback-to-pure convention as flowAdjustedLiveAumCr.
  avgLiveAumCrFlowAdjusted?: number | null;
  currentQuarterAvgLiveAumCrFlowAdjusted?: number | null;
  // Most recent prior day's closing live AUM, and the % change from it to
  // today's liveAumCr — null if no prior-day snapshot exists yet (e.g. a
  // brand-new AMC). May span more than 1 calendar day if collection had a gap.
  previousDayLiveAumCr: number | null;
  // The exact date previousDayLiveAumCr/oneDayChangePct were computed
  // against -- null whenever previousDayLiveAumCr itself is null. Exists so
  // a post-processing step (e.g. applyGoldSilverBlendToLiveSnapshot) can
  // look up Gold/Silver data for the SAME date this cached snapshot
  // already used, instead of calling getPreviousDayLiveAum() fresh, which
  // could disagree on "yesterday" if the cache survives across an IST
  // midnight rollover (off-hours TTL can run up to msUntilNextMarketOpen())
  // -- that mismatch silently combined an equity figure from one date with
  // a Gold/Silver figure from a different date, including flipping the
  // sign of a blended AMC's displayed 1D Change on some nights.
  previousDaySnapshotDate: string | null;
  oneDayChangePct: number | null;
  // Estimated net flow for this report period vs. the prior period's holdings
  // repriced through this period's month-end (see getNetFlowForPeriod) — null
  // until a prior period exists AND its daily-snapshot backfill has run.
  // Conflates genuine investor subscriptions/redemptions with the fund
  // manager's own trading activity — an approximation, not a pure flows figure.
  netFlowCr: number | null;
  // netFlowCr / netFlowPriorPeriodReportedAumCr (NOT netFlowBaselineCr) --
  // matches getAumGrowthComparison's "Net Flow %" denominator exactly, so
  // the Overview table and the AUM Growth tab never show two different
  // percentages for the same underlying flow amount.
  netFlowPct: number | null;
  // true when netFlowCr/netFlowPct came from a manually-entered
  // amc_listed_stock override (see getEffectiveNetFlowForPeriod in
  // history.ts) instead of the calculated formula -- drives the "Manual"
  // badge on the Overview table and AMC detail page. Never true outside
  // live mode (amc-as-of.ts/overview-as-of.ts force netFlowCr to null).
  netFlowIsManual: boolean;
  netFlowPriorPeriod: string | null;
  netFlowPriorPeriodReportedAumCr: number | null;
  netFlowBaselineCr: number | null;
  // liveAumCr + the full netFlowCr (this period's own calculated flow, the
  // most recent one available), flat -- but only once today reaches the
  // "extra lag" window (a full calendar month after this period's own
  // month-end; see flowAdjustmentForDate in history.ts), null before that.
  // A display-only estimate of what Live AUM looks like while waiting on
  // the next period's file. Never written to live_aum_daily_snapshot (see
  // compute-live-aum.ts's writeDailySnapshot) -- that table's own net-flow
  // baseline must stay pure MTM, or next period's getNetFlowForPeriod
  // would net a real reported AUM against an already-inflated baseline and
  // permanently understate that period's true flow. null whenever
  // netFlowCr itself is null (e.g. a brand-new AMC with no prior period
  // yet) -- liveAumCr is always the fallback.
  flowAdjustedLiveAumCr: number | null;
  // The flow the "Incl. Est. Flow" toggle adds (flowAdjustedLiveAumCr and
  // every flow-adjusted average): SCORE's equity net flow for the month
  // after the report period for the 8 AMCs it covers, else the manual
  // override, else netFlowCr (see getGapFlowForPeriod). gapFlowScoreTo is
  // the SCORE snapshot it runs to (a month-end, or e.g. the 15th while that
  // month is still partial). Optional/absent outside live mode.
  gapFlowCr?: number | null;
  gapFlowSource?: "score" | "manual" | "estimate" | null;
  gapFlowScoreTo?: string | null;
}

// Overview table-only benchmark row (Nifty 50 / Nifty 500) -- computed
// client-side by amc-grid.tsx from indexLiveLevels (live path) + the
// index*ByKey fields on OverviewAdjustments (avg/hist-live path), mirroring
// exactly how adjustedAmcs blends data.amcs with adjustments.data. Never
// folded into computeTotals/Industry Total -- these aren't AMCs.
export interface IndexBenchmarkRow {
  indexKey: IndexKey;
  displayName: string;
  avgLiveAumCr: number | null;
  avgAumCr: number | null;
  avgAumQoQChangePct: number | null;
  liveAumCr: number | null;
  oneDayChangePct: number | null;
  // Non-null only in "hist-live" AUM Basis mode (indices have no disclosed
  // "Reported AUM" figure) -- reportedColumnLabel/deltaPct both render "—"
  // for these rows in "reported" mode, per the confirmed "not applicable"
  // convention.
  reportedAumCr: number | null;
  deltaPct: number | null;
}

export type DhanStatus = "ok" | "degraded" | "unavailable";

export interface LiveAumSnapshot {
  amcs: AmcLiveAum[];
  totalLiveAumCr: number;
  totalReportedAumCr: number;
  // Sum of every AMC's cashEquivalentCr + bankDebtRepoCr -- industry-wide
  // cash and liquid debt (repo/CDs/CPs/G-Secs), for the Overview "Industry
  // Cash & Liquid Debt" card. Always populated in both live and historical
  // (asOfDate) modes -- see overview-as-of.ts for how the historical path
  // reconstructs this without a price/isin_daily_price join (cash/debt line
  // items are never DHAN-priceable, so live value already equals reported
  // value for them).
  industryCashDebtCr: number;
  reportPeriod: string;
  computedAt: string;
  dhanStatus: DhanStatus;
  // The specific reason the last DHAN call failed (expired token, rate limit,
  // network error), when known — null if every DHAN call succeeded, or if
  // dhanStatus reflects only benign per-instrument gaps (e.g. an illiquid
  // stock DHAN just doesn't have a quote for) rather than a call-level error.
  // Prefer this over dhanStatus's generic per-state banner text when present,
  // since it's the true cause rather than a guess.
  dhanErrorDetail: string | null;
  // True when this computation never asked DHAN at all: not a trading day,
  // off-hours and not forced, or another instance held the fetch lease
  // (dhan-lease.ts). lastCloseStocks is then not a real reading of today's
  // close, so the daily cron must not let it overwrite today's last-close
  // log (see the cron's lastCloseBookkeeping step). Optional: only
  // compute-live-aum.ts sets it.
  dhanFetchSkipped?: boolean;
  // De-duplicated by ISIN across all 56 AMCs — NOT a sum of each AMC's
  // holdingsCount, which would count e.g. a stock held by 50 AMCs 50 times.
  // Always industry-wide (not affected by the Overview page's search filter).
  distinctHoldingsCount: number;
  distinctDebtInstrumentCount: number;
  distinctLivePricedCount: number;
  // Distinct ISINs that were priced successfully before (a stored prior
  // close exists) but got NO live price this run — the live-coverage-
  // regression signal. 0 whenever DHAN coverage is fully intact; benign
  // never-priceable holdings don't count here. Meaningful only while
  // pricesAreLive (on non-trading days everything falls back to last close
  // by design).
  distinctLastCloseCount: number;
  // The actual stocks behind distinctLastCloseCount, sorted by name -- lets
  // the Overview banner name them instead of just showing a count.
  // daysUnchanged: consecutive most-recent days (from isin_daily_price) this
  // ISIN's stored close price hasn't moved at all -- a cheap, no-new-schema
  // proxy for "stuck / likely suspended" vs. "brand new, no history yet"
  // (null) vs. "just a one-off gap" (small number). See computeDaysUnchanged.
  // autoMuted: true once this ISIN should stop showing in the active
  // warning -- either N consecutive trading days of last_close (see
  // getMutedIsins, last-close-mute.ts) or a manual "Accept" with a reason.
  // muteReason: the manually-typed reason behind an Accept-triggered mute;
  // null for a timer-based mute (or when not muted at all).
  lastCloseStocks: {
    isin: string;
    companyName: string;
    daysUnchanged: number | null;
    autoMuted: boolean;
    muteReason: string | null;
  }[];
  // Whether every currently-*active* (non-muted) last-close stock has been
  // dismissed for today via "Ignore for today" -- see
  // last-close-dismissal.ts. Muted stocks are excluded from this check
  // entirely, since they're already suppressed by a separate mechanism.
  lastCloseDismissedToday: boolean;
  // Industry-wide, deduped-by-ISIN list of currently-active auto-detected
  // split/bonus adjustments (see split-detection.ts) -- same shape/spirit as
  // lastCloseStocks above: always visible and reversible, never a silent
  // background correction. Optional: only compute-live-aum.ts populates it
  // for now (historical/asOfDate mode doesn't reconstruct this -- a
  // deliberately deferred scope decision).
  shareAdjustments?: {
    isin: string;
    companyName: string;
    reportPeriod: string;
    multiplier: number;
    firstDetectedOn: string;
    priceBeforeInr: number;
    priceAfterInr: number;
  }[];
  // The calendar date (IST) the shown prices actually reflect. Equals
  // today's date when pricesAreLive; otherwise the last real trading day's
  // date (see lastTradingDayIstString) — lets the UI show "Prices as of
  // {date}'s close" without doing its own date/timezone math client-side.
  priceAsOfDate: string;
  // Whether this computation attempted a fresh DHAN fetch at all (true on
  // any trading day, even one where DHAN itself failed) vs. deliberately
  // skipped it because today isn't a trading day. Drives whether the UI
  // shows a ticking "Updated Xs ago" or a stable "As of {date}'s close".
  pricesAreLive: boolean;
  // Set on /api/live-aum responses. null = live mode (real-time DHAN
  // repricing); a date = historical mode, where every AMC shows its
  // canonical daily snapshot on or before that date instead (see
  // computeOverviewAsOf). min/maxSnapshotDate bound the Overview's
  // historical date picker. Optional because computeLiveAum itself doesn't
  // populate them — the route layer does.
  asOfDate?: string | null;
  minSnapshotDate?: string | null;
  maxSnapshotDate?: string | null;
  // Resolved bounds of the two rolling-90-day windows behind
  // AmcLiveAum.avgLiveAumCr90d/avgLiveAumCrPrev90d -- so the client can
  // render an exact date range without redoing "today minus N days" math.
  // Not populated in historical (asOfDate) mode, matching avgLiveAumCr90d
  // itself being null there.
  last90Start?: string;
  last90End?: string;
  prev90Start?: string;
  prev90End?: string;
  // Standing regression guard for the Daily Data tab: set (non-null) if
  // ANY stored trading day currently has DHAN price coverage below 80% --
  // not just the latest, so a past gap keeps surfacing until it's actually
  // fixed. Optional/route-populated, same convention as min/maxSnapshotDate
  // above; not populated in historical (asOfDate) mode.
  dailyDataQualityAlert?: { count: number; worstDate: string; worstPct: number } | null;
  // Live index level + 1D change for the Overview table's Nifty 50/Nifty
  // 500 benchmark rows -- route-populated (refreshLiveIndexLevels), same
  // optional convention as the fields above. Not populated in historical
  // (asOfDate) mode.
  indexLiveLevels?: Record<IndexKey, { liveLevelValue: number | null; oneDayChangePct: number | null }>;
  // Recently auto-corrected DHAN-outage days (see outage-reclaim.ts) --
  // always visible when non-empty, never gated behind a click, same
  // disclosure convention as shareAdjustments above. Route-populated
  // (getRecentOutageReclaims); not populated in historical (asOfDate) mode.
  outageReclaims?: {
    kind: "amc_isin" | "index_level";
    snapshotDate: string;
    correctedIsinCount: number | null;
    indexKeysCorrected: string[] | null;
    detail: string | null;
    correctedAt: string | null;
  }[];
  // Recently auto-corrected stale DHAN security-ID mappings (see
  // stale-mapping-reclaim.ts) -- same always-visible-when-non-empty
  // disclosure convention as outageReclaims above. Route-populated
  // (getRecentStaleMappingCorrections); not populated in historical
  // (asOfDate) mode.
  staleMappingCorrections?: {
    isin: string;
    companyName: string;
    oldSecurityId: string | null;
    newSecurityId: string;
    // null for rows predating this column (genuinely unrecorded, not
    // zero) -- see the schema comment on staleMappingCorrectionLog.
    backfillDatesCount: number | null;
    correctedAt: string;
  }[];
  // Stale-mapping candidates where DHAN's own instrument master has no
  // entry at all, so reclaimStaleInstrumentMappings can't self-heal them
  // (see stale-mapping-reclaim.ts) -- unlike the other disclosures on
  // this type, this one genuinely needs a human look, not just FYI.
  unresolvedStaleMappings?: {
    isin: string;
    companyName: string;
    oldSecurityId: string | null;
    firstCheckedAt: string;
    lastCheckedAt: string;
  }[];
}

export interface ComputedLiveAum {
  snapshot: LiveAumSnapshot;
  holdingsByAmcId: Map<number, HoldingLiveView[]>;
}
