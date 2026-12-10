import { sql } from "drizzle-orm";
import {
  pgTable,
  serial,
  text,
  numeric,
  integer,
  timestamp,
  boolean,
  date,
  jsonb,
  uniqueIndex,
  index,
  check,
} from "drizzle-orm/pg-core";

// Static AMC identity — one row per AMC, ever. Written once on first import.
export const amcs = pgTable(
  "amcs",
  {
    id: serial("id").primaryKey(),
    slug: text("slug").notNull(),
    overviewName: text("overview_name").notNull(),
    sheetName: text("sheet_name").notNull(),
  },
  (t) => [uniqueIndex("amcs_slug_idx").on(t.slug)]
);

// Per-period reported figures for an AMC. Unique on (amcId, reportPeriod) so
// re-uploading the same month's file is an upsert (last upload wins), while
// older periods are retained for history.
export const amcPeriods = pgTable(
  "amc_periods",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    reportPeriod: text("report_period").notNull(), // "2026-06"
    reportedAumCr: numeric("reported_aum_cr", { precision: 18, scale: 4 }).notNull(),
    prevReportedAumCr: numeric("prev_reported_aum_cr", { precision: 18, scale: 4 }),
    changeMomPct: numeric("change_mom_pct", { precision: 12, scale: 8 }),
    changeCr: numeric("change_cr", { precision: 18, scale: 4 }),
    sheetTotalHoldingsValueCr: numeric("sheet_total_holdings_value_cr", {
      precision: 18,
      scale: 4,
    }).notNull(),
    residualPlugCr: numeric("residual_plug_cr", { precision: 18, scale: 4 }).notNull(),
    // Every figure above is actually only the AMC's Growth/Equity Funds AUM slice --
    // confirmed from the source workbook, which breaks each AMC's Total MF AUM into
    // three categories (Growth/Equity + Income/Debt + Other = Total). These two
    // categories were never parsed until the Total AUM Growth tab needed them.
    // Nullable: periods imported before this feature don't have them until backfilled.
    incomeDebtAumCr: numeric("income_debt_aum_cr", { precision: 18, scale: 4 }),
    prevIncomeDebtAumCr: numeric("prev_income_debt_aum_cr", { precision: 18, scale: 4 }),
    otherFundsAumCr: numeric("other_funds_aum_cr", { precision: 18, scale: 4 }),
    prevOtherFundsAumCr: numeric("prev_other_funds_aum_cr", { precision: 18, scale: 4 }),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("amc_periods_amc_period_idx").on(t.amcId, t.reportPeriod)]
);

// Per-holding rows for an AMC in a given period. Re-import deletes+reinserts
// only the rows scoped to (amcId, reportPeriod) — other periods are untouched.
export const holdings = pgTable(
  "holdings",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    reportPeriod: text("report_period").notNull(),
    companyName: text("company_name").notNull(),
    sector: text("sector").notNull(),
    mcapClassification: text("mcap_classification"),
    isin: text("isin"), // null when source had "0" or blank
    isPriceable: boolean("is_priceable").notNull(),
    marketValueCr: numeric("market_value_cr", { precision: 18, scale: 4 }).notNull(),
    shares: numeric("shares", { precision: 20, scale: 2 }).notNull(),
    weightPct: numeric("weight_pct", { precision: 12, scale: 8 }),
    prevMarketValueCr: numeric("prev_market_value_cr", { precision: 18, scale: 4 }),
    prevShares: numeric("prev_shares", { precision: 20, scale: 2 }),
    prevWeightPct: numeric("prev_weight_pct", { precision: 12, scale: 8 }),
    changeMarketValueCr: numeric("change_market_value_cr", { precision: 18, scale: 4 }),
    changeShares: numeric("change_shares", { precision: 20, scale: 2 }),
    changeWeightPct: numeric("change_weight_pct", { precision: 12, scale: 8 }),
  },
  (t) => [
    index("holdings_amc_period_idx").on(t.amcId, t.reportPeriod),
    index("holdings_amc_period_isin_idx").on(t.amcId, t.reportPeriod, t.isin),
    index("holdings_isin_idx").on(t.isin),
  ]
);

// ISIN -> DHAN security_id mapping. Not period-scoped.
export const instrumentMap = pgTable("instrument_map", {
  isin: text("isin").primaryKey(),
  securityId: text("security_id").notNull(),
  exchangeSegment: text("exchange_segment").notNull(), // "NSE_EQ" | "BSE_EQ"
  tradingSymbol: text("trading_symbol"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ISIN -> Finnhub ticker symbol, for US-listed holdings. Synced rarely
// (Finnhub's symbol search resolves ISIN -> symbol directly, no manual
// mapping needed) — mirrors instrument_map's role but for foreign equities.
export const foreignInstrumentMap = pgTable("foreign_instrument_map", {
  isin: text("isin").primaryKey(),
  symbol: text("symbol").notNull(),
  companyName: text("company_name"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Daily-refreshed USD price cache for US-listed holdings — refreshed once a
// day (via cron) rather than fetched live per-request, since Finnhub's quote
// is only as fresh as the last US market close anyway during IST hours.
export const foreignPriceCache = pgTable("foreign_price_cache", {
  isin: text("isin").primaryKey(),
  priceUsd: numeric("price_usd", { precision: 18, scale: 4 }).notNull(),
  asOfDate: date("as_of_date").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Key-value settings: 'dhan_access_token', 'dhan_client_id',
// 'current_report_period', 'usd_inr_rate', 'usd_inr_rate_as_of'.
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Cross-instance coordination for DHAN's global (account-wide, not per-
// instance) 1 request/sec rate limit -- Vercel runs several concurrent
// serverless instances, each with its own independent in-memory cache (see
// cache.ts), so without this, multiple instances whose ~45s in-memory TTLs
// expire close together each independently call DHAN, and the combined
// request rate can exceed DHAN's real limit even though each instance's own
// fetchLtps() paces itself correctly in isolation. Confirmed as the live
// cause of a production incident on 2026-08-06 (two fresh computations
// ~105s apart both got a 429 rejecting the entire batch). Single fixed-id
// row -- the limit is DHAN-account-wide, not scoped to report period --
// atomically claimed via cache.ts's claimDhanFetchLease, an
// INSERT...ON CONFLICT...WHERE...RETURNING, NOT pg_advisory_lock: this
// app's db client (neon-http) is a stateless per-query HTTP driver with no
// persistent session for a lock to survive across, and the alternative
// WebSocket driver (transactional-client.ts) routes through Neon's
// PgBouncer transaction-mode pooler, which only guarantees a lock is safe
// inside one held transaction -- and holding a transaction open across a
// multi-second external DHAN call is an anti-pattern under pooling.
export const liveAumFetchLease = pgTable("live_aum_fetch_lease", {
  id: text("id").primaryKey(), // always the constant "dhan_ltp_fetch"
  ownerToken: text("owner_token").notNull(),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// One row per AMC per calendar day PER REPORT PERIOD being priced. A given
// (amcId, snapshotDate) pair can have MULTIPLE rows -- one per reportPeriod
// that's been repriced to that date -- e.g. both a reportPeriod='2026-05' row
// (May's real, live-tracked value) and a reportPeriod='2026-02' row (a
// hypothetical "what would Feb's frozen holdings be worth on this date" AUM
// Growth comparison), for the same date.
//
// isCanonical marks the ONE row per (amcId, snapshotDate) -- across every
// reportPeriod ever repriced to that date -- that represents real, actually-
// tracked history: either the daily cron's live write for "today", or
// whichever period's own natural forward-extension backfill first
// established that date. Every other reportPeriod's row for that same date
// is an ad-hoc AUM Growth comparison value and must never be read by code
// that wants "the" AUM for a date (trend charts, 1-day change, avg-AUM-since-
// report) -- see history.ts. Enforced at the DB level by
// live_aum_daily_snapshot_amc_date_canonical_idx below: a UNIQUE index scoped
// to isCanonical = true, so at most one row per (amcId, snapshotDate) can
// ever claim canonical status, regardless of any application bug.
// live_aum_daily_snapshot_amc_date_period_idx (the other unique index) makes
// writes for one specific reportPeriod idempotent, the same role the old
// (amcId, snapshotDate) constraint played before multiple reportPeriods per
// date were possible.
export const liveAumDailySnapshot = pgTable(
  "live_aum_daily_snapshot",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    snapshotDate: date("snapshot_date").notNull(),
    reportPeriod: text("report_period").notNull(),
    isCanonical: boolean("is_canonical").notNull().default(true),
    liveAumCr: numeric("live_aum_cr", { precision: 18, scale: 4 }).notNull(),
    reportedAumCr: numeric("reported_aum_cr", { precision: 18, scale: 4 }).notNull(),
    deltaCr: numeric("delta_cr", { precision: 18, scale: 4 }).notNull(),
    deltaPct: numeric("delta_pct", { precision: 12, scale: 8 }).notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("live_aum_daily_snapshot_amc_date_period_idx").on(t.amcId, t.snapshotDate, t.reportPeriod),
    uniqueIndex("live_aum_daily_snapshot_amc_date_canonical_idx")
      .on(t.amcId, t.snapshotDate)
      .where(sql`${t.isCanonical} = true`),
  ]
);

// One row per ISIN per calendar day — deduplicated industry-wide (a stock
// held by 50 AMCs stores one price row, not 50), mirroring the same
// distinct-by-ISIN approach used elsewhere for pricing/counts. Powers each
// holding's "1 Day Change" column. Unique on (isin, snapshotDate); overwritten
// intraday the same way live_aum_daily_snapshot is, so today's row tracks the
// latest computation rather than freezing on the first one.
export const isinDailyPrice = pgTable(
  "isin_daily_price",
  {
    id: serial("id").primaryKey(),
    isin: text("isin").notNull(),
    snapshotDate: date("snapshot_date").notNull(),
    priceInr: numeric("price_inr", { precision: 18, scale: 4 }).notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("isin_daily_price_isin_date_idx").on(t.isin, t.snapshotDate)]
);

// Overview-page benchmark rows (Nifty 50 / Nifty 500), kept entirely
// separate from the amcs/liveAumDailySnapshot tables so they never get
// summed into industry-wide AMC totals/counts. One row per index per
// calendar day, overwritten intraday the same way isinDailyPrice is --
// today's row is the "live" level; once no more polls arrive for that
// date it stands as the permanent historical close.
export const indexDailyLevel = pgTable(
  "index_daily_level",
  {
    id: serial("id").primaryKey(),
    indexKey: text("index_key").notNull(), // 'NIFTY_50' | 'NIFTY_500'
    snapshotDate: date("snapshot_date").notNull(),
    levelValue: numeric("level_value", { precision: 18, scale: 4 }).notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("index_daily_level_key_date_idx").on(t.indexKey, t.snapshotDate)]
);

// Industry-wide AMFI monthly data (Summary tab's "Industry Flows" panel) --
// not per-AMC, one row per calendar month. Bulk Flows is deliberately NOT a
// column here: it's always computed on read as equityNetFlowsCr -
// sipContributionsCr (verified exact on every sampled row against the
// source workbook's own Bulk column), so it can never drift out of sync
// with the two numbers it's derived from.
export const industryMonthlyFlow = pgTable(
  "industry_monthly_flow",
  {
    id: serial("id").primaryKey(),
    monthEndDate: date("month_end_date").notNull(),
    sipContributionsCr: numeric("sip_contributions_cr", { precision: 18, scale: 4 }).notNull(),
    equityNetFlowsCr: numeric("equity_net_flows_cr", { precision: 18, scale: 4 }).notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("industry_monthly_flow_month_idx").on(t.monthEndDate)]
);

// Idempotency guard AND visible audit trail for the automatic DHAN-outage
// detection+self-correction system (outage-detection.ts/outage-reclaim.ts).
// One row per (kind, snapshotDate). kind='amc_isin': a calendar date where
// the industry-wide last-close signature looked like a genuine DHAN outage
// (not a holiday -- see getRealTradingDatesInWindow). kind='index_level': a
// date where index_daily_level had a genuine gap for NIFTY 50/500. status
// starts 'detected' the moment the anomaly is first flagged; becomes
// 'corrected' once a real DHAN historical close has been written back (or
// 'no_data' if DHAN's historical endpoint genuinely had nothing for that
// date even with a healthy token -- rare, e.g. every affected ISIN
// delisted); 'failed' if the correction attempt itself threw (retried on a
// later cron run, unlike the other two terminal states).
export const outageReclaimLog = pgTable(
  "outage_reclaim_log",
  {
    id: serial("id").primaryKey(),
    kind: text("kind").notNull(), // 'amc_isin' | 'index_level'
    snapshotDate: date("snapshot_date").notNull(),
    status: text("status").notNull(), // 'detected' | 'corrected' | 'no_data' | 'failed'
    lastCloseIsinCount: integer("last_close_isin_count"), // amc_isin only
    universeIsinCount: integer("universe_isin_count"), // amc_isin only
    correctedIsinCount: integer("corrected_isin_count"), // amc_isin only
    indexKeysCorrected: jsonb("index_keys_corrected").$type<string[]>(), // index_level only
    detail: text("detail"),
    detectedAt: timestamp("detected_at", { withTimezone: true }).notNull().defaultNow(),
    correctedAt: timestamp("corrected_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("outage_reclaim_log_kind_date_idx").on(t.kind, t.snapshotDate)]
);

// One row per auto-corrected DHAN security-ID mapping drift (see
// stale-mapping-reclaim.ts): a single ISIN stuck on last_close for the
// auto-mute threshold's worth of trading days turned out to have a stale
// instrument_map entry (DHAN reissued its security ID and we never
// re-synced), self-corrected without human intervention. Distinct from
// outageReclaimLog above, which only ever fires for a whole-day,
// whole-universe outage (>=50% of ISINs last_close on one date) -- this
// catches the opposite shape of problem: one ISIN, wrong every day, for
// possibly many days, invisible to that day-level threshold. No unique
// constraint -- the same ISIN could in principle drift again later and
// get a second row.
export const staleMappingCorrectionLog = pgTable("stale_mapping_correction_log", {
  id: serial("id").primaryKey(),
  isin: text("isin").notNull(),
  companyName: text("company_name").notNull(),
  oldSecurityId: text("old_security_id"), // null if there was no prior mapping at all
  oldExchangeSegment: text("old_exchange_segment"),
  newSecurityId: text("new_security_id").notNull(),
  newExchangeSegment: text("new_exchange_segment").notNull(),
  correctedAt: timestamp("corrected_at", { withTimezone: true }).notNull().defaultNow(),
  // How many trading days backfillIsinPriceHistory actually found/wrote for
  // this ISIN's new security ID -- null for rows predating this column
  // (genuinely unrecorded, not zero), a real count (0 or more) for every
  // row going forward. 0 means the correction itself succeeded but DHAN's
  // historical API returned no usable closes for the new ID, which the UI
  // surfaces distinctly rather than unconditionally claiming success.
  backfillDatesCount: integer("backfill_dates_count"),
});

// One row PER ISIN (not per daily check) for a stale-mapping candidate
// where DHAN's own instrument master has no entry at all -- there's
// nothing to correct against, so reclaimStaleInstrumentMappings can't
// self-heal it. Upserted on `isin` rather than appended, since an
// unresolved ISIN would otherwise re-trigger every single day it stays a
// candidate and flood this log with duplicates. firstCheckedAt is never
// updated after first insert (answers "how long has this been stuck");
// lastCheckedAt advances on every re-check, so a row that stops being a
// candidate (resolved some other way) naturally ages out of any
// "recent" query without needing an explicit delete.
export const staleMappingUnresolvedLog = pgTable(
  "stale_mapping_unresolved_log",
  {
    id: serial("id").primaryKey(),
    isin: text("isin").notNull(),
    companyName: text("company_name").notNull(),
    oldSecurityId: text("old_security_id"),
    oldExchangeSegment: text("old_exchange_segment"),
    firstCheckedAt: timestamp("first_checked_at", { withTimezone: true }).notNull().defaultNow(),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("stale_mapping_unresolved_log_isin_idx").on(t.isin)]
);

// One row per (ISIN, trading date) where that ISIN was classified
// priceSource === "last_close" that day -- written only by the daily
// close-capture cron (4:05pm IST, plus its 6:05pm retry), not on every 45s
// poll, so a transient intraday blip doesn't count as a full missed day.
// Today's set tracks the latest close capture that actually asked DHAN (a
// successful retry replaces a failed earlier run's set); past dates are
// write-once history. Used to compute "N consecutive trading days without a live price" for the
// Overview banner's auto-mute feature -- see getMutedIsins in
// src/lib/aum/last-close-mute.ts.
export const isinLastCloseLog = pgTable(
  "isin_last_close_log",
  {
    id: serial("id").primaryKey(),
    isin: text("isin").notNull(),
    snapshotDate: date("snapshot_date").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("isin_last_close_log_isin_date_idx").on(t.isin, t.snapshotDate)]
);

// Active manual mutes -- one row per ISIN currently muted via the Overview
// banner's "Accept" flow (a known, human-confirmed reason like a merger or
// delisting), distinct from isinLastCloseLog's per-day history. Cleared
// by the daily cron the moment that ISIN gets a real live price again,
// mirroring the auto-mute timer's own "streak resets to 0 on recovery"
// behavior.
export const isinManualMute = pgTable("isin_manual_mute", {
  isin: text("isin").primaryKey(),
  reason: text("reason").notNull(),
  mutedAt: timestamp("muted_at", { withTimezone: true }).notNull().defaultNow(),
});

// One row per AMC per month, parsed once from the source workbook's "Cash
// Holdings" sheet (column K block -- confirmed a genuine one-row-per-AMC
// table of blended Cash & Cash Equivalent % of AUM, not scheme-specific).
// That sheet's window is a rolling 6 months, so this is persisted rather
// than re-parsed on every page load: future uploads can insert new months
// via the same import script without losing older ones the sheet itself
// has already rolled off. ccePct is a fraction (0.051, not 5.1), matching
// every other *Pct column in this schema and formatPct's expected input.
export const officialCceHistory = pgTable(
  "official_cce_history",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    month: text("month").notNull(), // "2025-12".."2026-05"
    ccePct: numeric("cce_pct", { precision: 12, scale: 8 }).notNull(),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("official_cce_history_amc_month_idx").on(t.amcId, t.month)]
);

// Manual overrides for the Total AUM Growth tab's editable columns (SIP Inflows,
// Reported AUM, Income/Debt AUM, Other Funds AUM). One row per AMC per report period;
// each column is nullable, meaning "not overridden -- use the computed/parsed default."
// Scoped to reportPeriod (not a calendar date) since these represent "current period"
// figures: overrides naturally stop applying once a new month is imported and
// current_report_period advances, while old periods' overrides remain as history.
export const totalAumGrowthOverrides = pgTable(
  "total_aum_growth_overrides",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    reportPeriod: text("report_period").notNull(),
    sipInflowOverrideCr: numeric("sip_inflow_override_cr", { precision: 18, scale: 4 }),
    reportedAumOverrideCr: numeric("reported_aum_override_cr", { precision: 18, scale: 4 }),
    incomeDebtAumOverrideCr: numeric("income_debt_aum_override_cr", { precision: 18, scale: 4 }),
    otherFundsAumOverrideCr: numeric("other_funds_aum_override_cr", { precision: 18, scale: 4 }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("total_aum_growth_overrides_amc_period_idx").on(t.amcId, t.reportPeriod)]
);

// Audit trail for the manual edits above: one row per changed field per save,
// so hand-entered figures stay traceable (what the override was before, what
// it became, when). Value semantics match the override columns themselves —
// null oldValueCr = "was the computed default (not overridden)", null
// newValueCr = "reset back to the computed default".
export const totalAumGrowthOverrideLog = pgTable(
  "total_aum_growth_override_log",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    reportPeriod: text("report_period").notNull(),
    // Which override column changed — same names as the API/DB fields
    // (sipInflowOverrideCr, reportedAumOverrideCr, incomeDebtAumOverrideCr,
    // otherFundsAumOverrideCr).
    field: text("field").notNull(),
    oldValueCr: numeric("old_value_cr", { precision: 18, scale: 4 }),
    newValueCr: numeric("new_value_cr", { precision: 18, scale: 4 }),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("total_aum_growth_override_log_amc_period_idx").on(t.amcId, t.reportPeriod)]
);

// One row per trading day: how much of that day's industry-wide holding
// universe actually got a live DHAN close, vs. debt/foreign/cash-equivalent
// lines that never could. The regression guard for the February backfill
// gap (which sat undetected for months) -- Total/Debt/Foreign/Live counts
// are industry-wide distinct counts (deduped by ISIN, or by lowercased
// company name for the no-ISIN debt/repo/cash lines), matching whichever
// reportPeriod each AMC's liveAumDailySnapshot canonically used that day.
// Upserted (unique on snapshotDate), not append-only, so a future
// re-backfill (like today's February fix) can simply recompute and
// overwrite the affected days rather than leaving stale rows behind.
export const dailyDataQuality = pgTable(
  "daily_data_quality",
  {
    id: serial("id").primaryKey(),
    snapshotDate: date("snapshot_date").notNull(),
    totalHoldings: integer("total_holdings").notNull(),
    debtInstruments: integer("debt_instruments").notNull(),
    foreignHoldings: integer("foreign_holdings").notNull(),
    // No ISIN and not debt/repo -- cash-equivalent lines ("Net Current
    // Asset", "Cash & Cash Equivalent"), no-ISIN derivative/option
    // positions, and defunct/delisted listings. Deliberately excludes the
    // handful of no-ISIN debt/repo lines (TREPS, Call Money, CBLO), which
    // stay inside debtInstruments above -- keeps every column mutually
    // exclusive so totalHoldings - debtInstruments - foreignHoldings -
    // nonIsinBearing - infFundUnits partitions cleanly with nothing double
    // counted and nothing left over.
    nonIsinBearing: integer("non_isin_bearing").notNull(),
    // Indian ISIN-bearing but "INF"-prefixed -- one AMC holding units of
    // another mutual fund/ETF, not an individual stock. isPriceable is
    // already false for these (see parse-amc-sheet.ts), so they were
    // already excluded from liveConsidered; this column makes that
    // exclusion visible instead of leaving them silently inside
    // indianStocks.
    infFundUnits: integer("inf_fund_units").notNull(),
    // TS property renamed from indianStocksAndCash now that the two extra
    // categories above are broken out separately -- physical column name
    // kept as-is (indian_stocks_and_cash) to avoid an ambiguous rename
    // migration; only the meaning/value changes, not the column identity.
    indianStocks: integer("indian_stocks_and_cash").notNull(),
    liveConsidered: integer("live_considered").notNull(),
    coveragePct: numeric("coverage_pct", { precision: 6, scale: 3 }).notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("daily_data_quality_date_idx").on(t.snapshotDate)]
);

// Current active per-(isin, reportPeriod) share-count correction, applied at
// live-compute read time on top of holdings.shares (never mutated) when a
// stock split/bonus is auto-detected (see split-detection.ts): the imported
// share count predates the split, so liveMarketValueCr = price * shares
// understates/overstates by the split ratio until the next import reports
// the corrected count. dismissedAt/dismissedReason let an admin reverse a
// wrong auto-detection (e.g. a coincidental price-ratio match that wasn't
// really a split) -- once dismissed, detection still logs new events for
// that (isin, reportPeriod) but stops re-activating this row automatically.
export const isinShareAdjustment = pgTable(
  "isin_share_adjustment",
  {
    id: serial("id").primaryKey(),
    isin: text("isin").notNull(),
    reportPeriod: text("report_period").notNull(),
    effectiveMultiplier: numeric("effective_multiplier", { precision: 14, scale: 6 }).notNull(),
    firstDetectedOn: date("first_detected_on").notNull(),
    lastDetectedOn: date("last_detected_on").notNull(),
    detectionCount: integer("detection_count").notNull().default(1),
    lastPriceBeforeInr: numeric("last_price_before_inr", { precision: 18, scale: 4 }).notNull(),
    lastPriceAfterInr: numeric("last_price_after_inr", { precision: 18, scale: 4 }).notNull(),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    dismissedReason: text("dismissed_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("isin_share_adjustment_isin_period_idx").on(t.isin, t.reportPeriod)]
);

// Append-only audit trail, one row per detected split/bonus event -- survives
// even after isinShareAdjustment is dismissed or its multiplier compounds
// further, and gives the daily cron idempotency for free (same
// onConflictDoNothing pattern as isinLastCloseLog).
export const isinShareAdjustmentLog = pgTable(
  "isin_share_adjustment_log",
  {
    id: serial("id").primaryKey(),
    isin: text("isin").notNull(),
    reportPeriod: text("report_period").notNull(),
    detectedOn: date("detected_on").notNull(),
    priceBeforeInr: numeric("price_before_inr", { precision: 18, scale: 4 }).notNull(),
    priceAfterInr: numeric("price_after_inr", { precision: 18, scale: 4 }).notNull(),
    rawRatio: numeric("raw_ratio", { precision: 14, scale: 6 }).notNull(),
    matchedRatio: numeric("matched_ratio", { precision: 14, scale: 6 }).notNull(),
    deviationPct: numeric("deviation_pct", { precision: 8, scale: 5 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("isin_share_adjustment_log_isin_period_date_idx").on(t.isin, t.reportPeriod, t.detectedOn)]
);

// Audit trail for imports. The reclaim* columns are null whenever this
// import did NOT advance current_report_period to a genuinely new period
// (a same/older-period re-upload has no forward gap to reclaim) -- only an
// import that did advance it gets 'pending' set right away, then 'success'/
// 'failed' once the background instrument-sync + reclaimForwardGap() run
// (see /api/admin/upload/route.ts) finishes. Surfaced on the Admin page so
// a background failure is never silently missed.
export const importLog = pgTable("import_log", {
  id: serial("id").primaryKey(),
  fileName: text("file_name").notNull(),
  reportPeriod: text("report_period").notNull(),
  amcsImported: integer("amcs_imported").notNull(),
  holdingsImported: integer("holdings_imported").notNull(),
  warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  reclaimStatus: text("reclaim_status"), // null | 'pending' | 'success' | 'failed'
  reclaimError: text("reclaim_error"),
  reclaimCompletedAt: timestamp("reclaim_completed_at", { withTimezone: true }),
});

// Gold/Silver ETF scheme registry -- one row per scheme, ever. Deliberately
// independent of DHAN/instrumentMap: sourced from AMFI's own public records
// via a free third-party reformatting API (api.tigzig.com/mf/v1), not DHAN's
// instrument master, so this feature carries none of DHAN's daily-token
// operational burden.
export const etfSchemes = pgTable(
  "etf_schemes",
  {
    id: serial("id").primaryKey(),
    schemeCode: integer("scheme_code").notNull(), // AMFI/TigZig numeric scheme code
    isin: text("isin"), // nullable -- a brand-new scheme can lack one for a few weeks
    name: text("name").notNull(),
    amc: text("amc").notNull(), // matches amcs.overviewName where that AMC also runs an equity scheme tracked in Overview
    assetClass: text("asset_class").notNull(), // 'gold' | 'silver'
    slug: text("slug").notNull(),
  },
  (t) => [uniqueIndex("etf_schemes_scheme_code_idx").on(t.schemeCode), uniqueIndex("etf_schemes_slug_idx").on(t.slug)]
);

// Per-quarter reported AUM baseline for an ETF scheme, captured from
// TigZig's "latest quarterly AAUM" snapshot the moment a new quarter first
// appears there. Unique on (schemeId, reportPeriod) so re-running the
// ingestion mid-quarter is a harmless upsert -- same shape as amcPeriods.
// navAtPeriodEnd is this scheme's own NAV at capture time, the denominator
// for the live-AUM price ratio.
export const etfPeriodAum = pgTable(
  "etf_period_aum",
  {
    id: serial("id").primaryKey(),
    schemeId: integer("scheme_id")
      .notNull()
      .references(() => etfSchemes.id, { onDelete: "cascade" }),
    reportPeriod: text("report_period").notNull(), // TigZig's own label, e.g. "June-2026"
    reportedAumCr: numeric("reported_aum_cr", { precision: 18, scale: 4 }).notNull(),
    navAtPeriodEnd: numeric("nav_at_period_end", { precision: 18, scale: 4 }).notNull(),
    capturedAt: timestamp("captured_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("etf_period_aum_scheme_period_idx").on(t.schemeId, t.reportPeriod)]
);

// Daily NAV per ETF scheme -- this feature's own price history, entirely
// separate from isinDailyPrice (DHAN-keyed), sourced from the same TigZig
// API as the AUM baseline above. Unique on (schemeId, snapshotDate),
// overwritten intraday the same way isinDailyPrice is.
export const etfDailyNav = pgTable(
  "etf_daily_nav",
  {
    id: serial("id").primaryKey(),
    schemeId: integer("scheme_id")
      .notNull()
      .references(() => etfSchemes.id, { onDelete: "cascade" }),
    snapshotDate: date("snapshot_date").notNull(),
    nav: numeric("nav", { precision: 18, scale: 4 }).notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("etf_daily_nav_scheme_date_idx").on(t.schemeId, t.snapshotDate)]
);

// Real month-end (and, from May-2026 onward, fortnightly) Exit AUM per
// ETF scheme, sourced from the user's own CRISIL "Index Funds" archive
// (see scripts/ingest-etf-crisil-exit-aum.ts) -- the ground-truth anchors
// that etfDailyAumEstimate's daily series is built to land on exactly.
// Deliberately separate from etfPeriodAum: that table is AMFI's own
// disclosed QUARTERLY average AUM baseline for the live-NAV-ratio
// estimate; this one is a real, independently-sourced point-in-time AUM
// figure used for a completely different purpose (the daily backfill).
// Keyed by exact date, not a "YYYY-MM" label, since the source cadence
// itself switches from monthly to fortnightly partway through the
// backfill window -- the reconciliation algorithm works between any two
// consecutive anchors regardless of spacing.
export const etfExitAumAnchor = pgTable(
  "etf_exit_aum_anchor",
  {
    id: serial("id").primaryKey(),
    schemeId: integer("scheme_id")
      .notNull()
      .references(() => etfSchemes.id, { onDelete: "cascade" }),
    anchorDate: date("anchor_date").notNull(), // the CRISIL file's own embedded NAV Date, never a folder/file name
    exitAumCr: numeric("exit_aum_cr", { precision: 18, scale: 4 }).notNull(),
    sourceFile: text("source_file").notNull(), // e.g. "3 Year AMFI Data/2026 04-April/042026_Index Funds.xlsx", for traceability
  },
  (t) => [uniqueIndex("etf_exit_aum_anchor_scheme_date_idx").on(t.schemeId, t.anchorDate)]
);

// The computed daily estimate bridging etfExitAumAnchor's real points:
// each day's AUM compounds the prior day's by that scheme's own NAV
// return (etfDailyNav), then a single constant Rs flow per day (solved so
// the segment lands exactly on the next anchor) is added -- a
// Modified-Dietz-style equal-daily-flow reconciliation, NOT the
// multiplicative ramp amcHistoricalAumEstimate uses (see
// src/lib/etf/historical-backfill.ts for the exact algorithm). Chosen
// because a single-commodity ETF's own tracking error vs. its own NAV is
// near-zero, so nearly the whole gap between the roll-forward and the
// next real anchor genuinely is investor flow, unlike the equity
// precedent where most of the gap is portfolio-vs-index tracking error.
export const etfDailyAumEstimate = pgTable(
  "etf_daily_aum_estimate",
  {
    id: serial("id").primaryKey(),
    schemeId: integer("scheme_id")
      .notNull()
      .references(() => etfSchemes.id, { onDelete: "cascade" }),
    snapshotDate: date("snapshot_date").notNull(),
    estimatedAumCr: numeric("estimated_aum_cr", { precision: 18, scale: 4 }).notNull(), // final, what every downstream reader uses
    rawCompoundedAumCr: numeric("raw_compounded_aum_cr", { precision: 18, scale: 4 }).notNull(), // pre-flow, pure NAV-compounded value, audit only
    dailyFlowCr: numeric("daily_flow_cr", { precision: 18, scale: 4 }).notNull(), // this segment's single solved constant, same value on every row in the segment
    anchorStartDate: date("anchor_start_date").notNull(),
    anchorEndDate: date("anchor_end_date").notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("etf_daily_aum_estimate_scheme_date_idx").on(t.schemeId, t.snapshotDate)]
);

// Which MCX futures contract currently stands in for "the price of gold/
// silver" -- one row per metal, hand-maintained via scripts/seed-mcx-
// contracts.ts (same reviewable-script convention as seed-etf-schemes.ts)
// rather than auto-detected, since choosing a contract (front-month vs a
// longer-dated one) is a judgment call, not something to silently
// auto-switch. Ingestion warns in logs when expiryDate is near, but never
// rewrites this table itself.
export const mcxTrackedContract = pgTable(
  "mcx_tracked_contract",
  {
    id: serial("id").primaryKey(),
    metal: text("metal").notNull(), // 'gold' | 'silver'
    securityId: text("security_id").notNull(), // DHAN's MCX_COMM security ID
    tradingSymbol: text("trading_symbol").notNull(), // e.g. "GOLD-05Oct2026-FUT", for readability in logs/admin
    expiryDate: date("expiry_date").notNull(),
  },
  (t) => [uniqueIndex("mcx_tracked_contract_metal_idx").on(t.metal)]
);

// Daily close price for whichever contract mcxTrackedContract currently
// points at, for that metal -- this feature's own price history, entirely
// separate from isinDailyPrice/etfDailyNav. securityId is stored per row
// (not just looked up from mcxTrackedContract) so a past row still shows
// which contract actually produced it even after a later reseed.
//
// No separate "period baseline" table alongside this one (unlike
// etfDailyNav+etfPeriodAum): the user chose a TRUE quarterly average for
// both the baseline and current-quarter MCX figures, and since that
// average is entirely self-computed (not an external authority's own
// disclosed figure the way AMFI's AAUM is), it's cheaper and always-fresh
// to compute both quarters' averages on the fly from this table --
// exactly how the equity Overview's own avgLiveAumCr/
// currentQuarterAvgLiveAumCr and the index benchmark rows'
// getAverageIndexLevelForRange already work (see src/lib/aum/history.ts,
// src/lib/aum/index-benchmarks.ts). See src/lib/mcx/compute.ts.
export const mcxDailyPrice = pgTable(
  "mcx_daily_price",
  {
    id: serial("id").primaryKey(),
    metal: text("metal").notNull(), // 'gold' | 'silver'
    snapshotDate: date("snapshot_date").notNull(),
    priceInr: numeric("price_inr", { precision: 18, scale: 4 }).notNull(), // per 10g (gold) / per kg (silver)
    securityId: text("security_id").notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("mcx_daily_price_metal_date_idx").on(t.metal, t.snapshotDate)]
);

// AMCs whose asset-management BUSINESS is itself a separately-listed
// company (e.g. HDFC Mutual Fund's manager, HDFC Asset Management
// Company, trades on NSE as HDFCAMC) -- not every AMC has one of these,
// so this is a sparse one-row-per-AMC table, not a column on `amcs`.
// Drives the AMC detail page's AUM Trend chart's optional share-price
// overlay (src/components/amc/aum-trend-chart.tsx). Price history itself
// lives in the existing isinDailyPrice table (see runAmcStockIngestion,
// src/lib/amc-stock/ingest.ts) -- this table is purely the amcId->ISIN
// mapping + each one's own backfill start date, seeded via
// scripts/seed-amc-listed-stocks.ts.
export const amcListedStock = pgTable(
  "amc_listed_stock",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    isin: text("isin").notNull(),
    tradingSymbol: text("trading_symbol").notNull(),
    // A column (not a hardcoded constant) so a future AMC can start from
    // its own listing date without a code change -- "2026-01-01" for the
    // first 7, per the user's explicit request.
    backfillFromDate: date("backfill_from_date").notNull(),
  },
  (t) => [uniqueIndex("amc_listed_stock_amc_id_idx").on(t.amcId)]
);

// User-provided monthly net flow for the amc_listed_stock AMCs -- these 8
// disclose their own flow figures as separately-listed companies, more
// authoritative than this app's own getNetFlowForPeriod approximation.
// One row per AMC per report period; null netFlowOverrideCr means "not
// overridden, use the calculated figure" (same convention as
// totalAumGrowthOverrides below). Always editable -- re-saving overwrites.
// A read-time overlay only: see getEffectiveNetFlowForPeriod in
// src/lib/aum/history.ts -- never written into live_aum_daily_snapshot.
export const amcManualNetFlow = pgTable(
  "amc_manual_net_flow",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    reportPeriod: text("report_period").notNull(),
    netFlowOverrideCr: numeric("net_flow_override_cr", { precision: 18, scale: 4 }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("amc_manual_net_flow_amc_period_idx").on(t.amcId, t.reportPeriod)]
);

// Audit trail for the manual net flow edits above -- same shape/reasoning
// as totalAumGrowthOverrideLog below, just one field so no `field` column.
export const amcManualNetFlowLog = pgTable(
  "amc_manual_net_flow_log",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    reportPeriod: text("report_period").notNull(),
    oldValueCr: numeric("old_value_cr", { precision: 18, scale: 4 }),
    newValueCr: numeric("new_value_cr", { precision: 18, scale: 4 }),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("amc_manual_net_flow_log_amc_period_idx").on(t.amcId, t.reportPeriod)]
);

// One dated snapshot per (amcId, asOfDate) for the "Fortnightly AMC
// Update" tab's hand-entered analyst fields (share count, PAT estimates,
// target PE, discount rates, SIP growth) -- scoped to the 8
// amc_listed_stock AMCs, though not FK-restricted to them at the schema
// level (enforced by the UI/API only, same convention as
// amc_manual_net_flow). Deliberately a NEW ROW per fortnight, never
// overwritten in place -- the dated-row model itself is the audit trail,
// unlike amc_manual_net_flow's single current-value-per-period design.
// Every pulled/computed field on that tab (CMP, QAAUM, correlation stats)
// is derived fresh at read time from this row's own asOfDate -- nothing
// about those lives in this table.
export const amcFortnightlyUpdate = pgTable(
  "amc_fortnightly_update",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    asOfDate: date("as_of_date").notNull(),
    noOfSharesCr: numeric("no_of_shares_cr", { precision: 18, scale: 4 }),
    patFy26aCr: numeric("pat_fy26a_cr", { precision: 18, scale: 4 }),
    patFy27eCr: numeric("pat_fy27e_cr", { precision: 18, scale: 4 }),
    patFy28eCr: numeric("pat_fy28e_cr", { precision: 18, scale: 4 }),
    targetPeBear: numeric("target_pe_bear", { precision: 10, scale: 2 }),
    targetPeBase: numeric("target_pe_base", { precision: 10, scale: 2 }),
    targetPeBull: numeric("target_pe_bull", { precision: 10, scale: 2 }),
    discountRateFy27Pct: numeric("discount_rate_fy27_pct", { precision: 7, scale: 4 }),
    discountRateFy26Pct: numeric("discount_rate_fy26_pct", { precision: 7, scale: 4 }),
    // AMC Analytics' Valuation Model: FY28E revenue and the Mcap / Sales
    // multiples for its Bear / Base / Bull target prices (the same maths as
    // the target PEs above, revenue in place of PAT). Null multiples mean
    // "use the Mcap / Sales chart's −1 SD / Mean / +1 SD".
    revenueFy28eCr: numeric("revenue_fy28e_cr", { precision: 18, scale: 4 }),
    targetMcapSalesBear: numeric("target_mcap_sales_bear", { precision: 10, scale: 2 }),
    targetMcapSalesBase: numeric("target_mcap_sales_base", { precision: 10, scale: 2 }),
    targetMcapSalesBull: numeric("target_mcap_sales_bull", { precision: 10, scale: 2 }),
    // SIP AMC Growth -- 5 periods (QTD, prior quarter, prior-prior
    // quarter, same quarter last year, prior quarter last year), each
    // with its own Val and SIP/Equity AUM % -- QoQ/YoY are computed from
    // these Vals, never stored.
    sipAmcQtdValCr: numeric("sip_amc_qtd_val_cr", { precision: 18, scale: 4 }),
    sipAmcQtdPct: numeric("sip_amc_qtd_pct", { precision: 7, scale: 4 }),
    sipAmcPrevQValCr: numeric("sip_amc_prev_q_val_cr", { precision: 18, scale: 4 }),
    sipAmcPrevQPct: numeric("sip_amc_prev_q_pct", { precision: 7, scale: 4 }),
    sipAmcPrevQ2ValCr: numeric("sip_amc_prev_q2_val_cr", { precision: 18, scale: 4 }),
    sipAmcPrevQ2Pct: numeric("sip_amc_prev_q2_pct", { precision: 7, scale: 4 }),
    sipAmcYoyQValCr: numeric("sip_amc_yoy_q_val_cr", { precision: 18, scale: 4 }),
    sipAmcYoyQPct: numeric("sip_amc_yoy_q_pct", { precision: 7, scale: 4 }),
    sipAmcYoyQ2ValCr: numeric("sip_amc_yoy_q2_val_cr", { precision: 18, scale: 4 }),
    sipAmcYoyQ2Pct: numeric("sip_amc_yoy_q2_pct", { precision: 7, scale: 4 }),
    // Which fiscal quarter the 5 SIP AMC Growth rows above are anchored to
    // (e.g. fy=2027, quarter=3 -> "Q3FY27") -- unlike SIP Industry Growth,
    // there's no live per-AMC SIP data source to auto-derive "latest
    // available" from, so the analyst picks it directly; null until first
    // set, falling back to today's own calendar fiscal quarter.
    sipAmcLatestFy: numeric("sip_amc_latest_fy", { precision: 6, scale: 0 }),
    sipAmcLatestQuarter: numeric("sip_amc_latest_quarter", { precision: 1, scale: 0 }),
    // SIP Industry Growth -- same 5-period shape, monthly instead of
    // quarterly, Val only (no per-row %, matching the sample layout).
    sipIndustryMtdValCr: numeric("sip_industry_mtd_val_cr", { precision: 18, scale: 4 }),
    sipIndustryPrevMValCr: numeric("sip_industry_prev_m_val_cr", { precision: 18, scale: 4 }),
    sipIndustryPrevM2ValCr: numeric("sip_industry_prev_m2_val_cr", { precision: 18, scale: 4 }),
    sipIndustryYoyMValCr: numeric("sip_industry_yoy_m_val_cr", { precision: 18, scale: 4 }),
    sipIndustryYoyM2ValCr: numeric("sip_industry_yoy_m2_val_cr", { precision: 18, scale: 4 }),
    // SIP Industry Growth (Quarterly) -- same 5-period shape as the
    // monthly card above, summed over fiscal quarters instead of looked
    // up per month (sipContributionsCr is a flow, so a quarter's figure
    // is the sum of its 3 months, not one month's value) -- Val only (no
    // per-row %, matching the monthly card's own convention).
    sipIndustryQtrQtdValCr: numeric("sip_industry_qtr_qtd_val_cr", { precision: 18, scale: 4 }),
    sipIndustryQtrPrevQValCr: numeric("sip_industry_qtr_prev_q_val_cr", { precision: 18, scale: 4 }),
    sipIndustryQtrPrevQ2ValCr: numeric("sip_industry_qtr_prev_q2_val_cr", { precision: 18, scale: 4 }),
    sipIndustryQtrYoyQValCr: numeric("sip_industry_qtr_yoy_q_val_cr", { precision: 18, scale: 4 }),
    sipIndustryQtrYoyQ2ValCr: numeric("sip_industry_qtr_yoy_q2_val_cr", { precision: 18, scale: 4 }),
    // One-off override of which amc_scores snapshot date the "AMC Score"
    // card anchors to (see src/lib/aum/amc-score.ts) -- same
    // no-carry-forward rule as the SIP Industry anchor overrides above;
    // null falls back to the latest snapshot date available for this AMC.
    amcScoreAnchorDate: date("amc_score_anchor_date"),
    // The Overview card's analyst-written writeup -- free text, carried
    // forward on a new snapshot like every other manual field. Populated
    // either by hand or via the "Regenerate from data" button's
    // deterministic (non-AI) template; never silently auto-written.
    summary: text("summary"),
    // Manual override of the Overview card's Buy/Accumulate/Hold/Reduce/
    // Sell verdict, or the literal string "custom" (see verdictCustomText
    // below) -- null means "follow the auto-suggestion" computed from this
    // snapshot's own Base-case Target Price upside % against the global
    // verdict_thresholds setting (see appSettings below).
    verdictOverride: text("verdict_override"),
    // The analyst's own free-typed verdict label, used only when
    // verdictOverride === "custom" -- a short label (UI caps it at 40
    // chars), shown in the same pill as the 5 fixed tiers but in a neutral
    // color, since arbitrary text has no inherent sentiment to color by.
    verdictCustomText: text("verdict_custom_text"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("amc_fortnightly_update_amc_date_idx").on(t.amcId, t.asOfDate)]
);

// Each listed AMC's quarterly SIP history, one row per fiscal quarter --
// what AMC Analytics' cross-AMC SIP table reads. The Fortnightly cards keep
// their own 5 slots; every card save also writes the slot's quarter here,
// so history builds up as the latest quarter moves forward. Older quarters
// came from a one-off backfill. Both columns nullable: a quarter can have
// a % without a ₹ figure (or the other way round).
export const amcSipQuarterly = pgTable(
  "amc_sip_quarterly",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    // Indian fiscal year it ends in (2027 = FY27) and quarter (1 = Apr–Jun).
    fiscalYear: integer("fiscal_year").notNull(),
    quarter: integer("quarter").notNull(),
    sipCr: numeric("sip_cr", { precision: 18, scale: 4 }),
    // SIP / Eq AUM as a fraction (0.094 = 9.4%), as on the cards.
    sipEqAumPct: numeric("sip_eq_aum_pct", { precision: 7, scale: 4 }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("amc_sip_quarterly_amc_fy_q_idx").on(t.amcId, t.fiscalYear, t.quarter),
    check("amc_sip_quarterly_quarter_check", sql`${t.quarter} BETWEEN 1 AND 4`),
  ]
);

// AMC Analytics' Valuation Model estimates for fiscal years the Fortnightly
// snapshot has no column for (FY29 onward): PAT and revenue, ₹ Cr, one
// current figure per AMC and year -- not a dated snapshot. FY26A–FY28E
// stay in amc_fortnightly_update's own columns, so the Fortnightly tab and
// this table never hold the same figure twice (see valuation/target-year.ts).
export const amcValuationEstimate = pgTable(
  "amc_valuation_estimate",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    // Indian fiscal year it ends in (2029 = FY29).
    fiscalYear: integer("fiscal_year").notNull(),
    patCr: numeric("pat_cr", { precision: 18, scale: 4 }),
    revenueCr: numeric("revenue_cr", { precision: 18, scale: 4 }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("amc_valuation_estimate_amc_fy_idx").on(t.amcId, t.fiscalYear)]
);

// User-provided ground-truth monthly exit equity AUM for the 8
// amc_listed_stock AMCs, covering 2022-12 through 2025-12 -- the period
// before any real monthly holdings import exists (earliest real
// amc_periods data is 2025-12). Deliberately separate from amcPeriods:
// these are anchors for an index-return-based daily estimate (see
// historical-backfill.ts), not real reported-AUM-from-a-holdings-sheet
// data, and mixing the two would corrupt every amcPeriods-driven
// period-picker (AUM Growth, Sectoral Holdings, Total AUM Growth, etc).
export const amcHistoricalAumAnchor = pgTable(
  "amc_historical_aum_anchor",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    // "YYYY-MM", mirrors amcPeriods.reportPeriod's own convention for
    // readability only -- this table has no relation to amcPeriods.
    reportMonth: text("report_month").notNull(),
    // The actual last NSE trading day of that month (not always the
    // literal calendar last day) -- what the compounding math keys off,
    // since it must land on a real NIFTY_500 index_daily_level row.
    monthEndDate: date("month_end_date").notNull(),
    exitAumCr: numeric("exit_aum_cr", { precision: 18, scale: 4 }).notNull(),
  },
  (t) => [uniqueIndex("amc_historical_aum_anchor_amc_month_idx").on(t.amcId, t.reportMonth)]
);

// The computed daily estimate bridging amcHistoricalAumAnchor's monthly
// points: each day's AUM compounds the prior day's by that day's NIFTY_500
// return, then gets multiplicatively ramped so every month boundary lands
// exactly on the next anchor (see historical-backfill.ts for the exact
// algorithm). Fully separate from liveAumDailySnapshot on purpose -- this
// is an index-proxy estimate for a period with no real holdings data, not
// a real per-stock-repriced snapshot, and keeping it in its own table
// means it can never collide with that table's isCanonical partial index
// or be mistaken for real history by getCanonicalSnapshotDateBounds() and
// similar cross-AMC readers. src/lib/amc-stock/correlation-summary.ts and
// src/lib/aum/history.ts prepend this table's rows before the real
// liveAumDailySnapshot ones when building an AMC's aumHistory.
export const amcHistoricalAumEstimate = pgTable(
  "amc_historical_aum_estimate",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    snapshotDate: date("snapshot_date").notNull(),
    // Final, drift-adjusted value -- what every downstream reader uses.
    estimatedAumCr: numeric("estimated_aum_cr", { precision: 18, scale: 4 }).notNull(),
    // Pre-adjustment pure NIFTY_500-compounded value, kept alongside the
    // final one purely for audit/debugging so the ramp math can be
    // verified without recomputing it from scratch.
    rawCompoundedAumCr: numeric("raw_compounded_aum_cr", { precision: 18, scale: 4 }).notNull(),
    // Which monthly segment (its END anchor) produced this row.
    anchorMonthEndDate: date("anchor_month_end_date").notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("amc_historical_aum_estimate_amc_date_idx").on(t.amcId, t.snapshotDate)]
);

// The whole industry's month-end exit equity AUM (₹ Cr) before the live
// series starts (1 Jan 2026), from the user's "AUM Breakup" workbook's
// Equity column -- the anchors industryHistoricalAumEstimate is bridged
// between. Same shape as amcHistoricalAumAnchor, without an AMC.
export const industryHistoricalAumAnchor = pgTable(
  "industry_historical_aum_anchor",
  {
    id: serial("id").primaryKey(),
    // "YYYY-MM", readability only.
    reportMonth: text("report_month").notNull(),
    // The month's last NIFTY_500 trading day -- what the compounding keys off.
    monthEndDate: date("month_end_date").notNull(),
    exitAumCr: numeric("exit_aum_cr", { precision: 18, scale: 4 }).notNull(),
  },
  (t) => [uniqueIndex("industry_historical_aum_anchor_month_idx").on(t.reportMonth)]
);

// Daily industry equity AUM modelled between those anchors with the same
// method as amcHistoricalAumEstimate (NIFTY_500 compounding plus a
// multiplicative ramp onto each month-end). Kept apart from
// liveAumDailySnapshot for the same reason: only getIndustryAumHistory and
// the range export's Industry Total read it, never the live-data readers
// or getCanonicalSnapshotDateBounds().
export const industryHistoricalAumEstimate = pgTable(
  "industry_historical_aum_estimate",
  {
    id: serial("id").primaryKey(),
    snapshotDate: date("snapshot_date").notNull(),
    estimatedAumCr: numeric("estimated_aum_cr", { precision: 18, scale: 4 }).notNull(),
    rawCompoundedAumCr: numeric("raw_compounded_aum_cr", { precision: 18, scale: 4 }).notNull(),
    anchorMonthEndDate: date("anchor_month_end_date").notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("industry_historical_aum_estimate_date_idx").on(t.snapshotDate)]
);

// Shared run ledger for the daily cron, the GitHub Actions ops probe and the
// Claude Code agent loops (data-ops / ingest / analyst / dev). One row per
// node outcome -- e.g. one row per cron step with its timing and warnings
// (which were previously discarded), one per probe check, one per agent
// diagnosis/repair/proposal. Read by the /admin Agent Ops panel and by the
// 18:05 retry cron (which only acts if the 16:05 run is missing or failed).
// Append-only by design; nothing updates rows after insert.
export const opsRunLog = pgTable(
  "ops_run_log",
  {
    id: serial("id").primaryKey(),
    // Groups the rows written by one run (e.g. one cron invocation).
    runId: text("run_id").notNull(),
    source: text("source").$type<"cron" | "probe" | "agent">().notNull(),
    // Which loop/job, e.g. "daily-snapshot", "ops-probe", "data-ops".
    loop: text("loop").notNull(),
    // The step/check/agent node within it, e.g. "runEtfIngestion".
    node: text("node").notNull(),
    status: text("status").$type<"ok" | "warn" | "fail" | "proposal" | "fixed" | "skipped">().notNull(),
    summary: text("summary").notNull(),
    details: jsonb("details").$type<Record<string, unknown>>(),
    durationMs: integer("duration_ms"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ops_run_log_created_at_idx").on(t.createdAt),
    index("ops_run_log_loop_created_at_idx").on(t.loop, t.createdAt),
  ]
);

// Daily valuation multiples for the 8 listed AMCs, loaded from the user's
// Ace Equity export (one row per AMC per trading date) by dropping the Excel
// into the Stock Correlation tab. All four raw columns are kept so the
// "consolidated, else standalone" rule lives in code (getAmcValuationSeries)
// and a re-upload can tell exactly which field changed. Never committed to
// the repo: the data is vendor-licensed and the repo is public.
export const amcValuationDaily = pgTable(
  "amc_valuation_daily",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    peCons: numeric("pe_cons", { precision: 12, scale: 4 }),
    peSa: numeric("pe_sa", { precision: 12, scale: 4 }),
    mcapNsCons: numeric("mcap_ns_cons", { precision: 12, scale: 4 }),
    mcapNsSa: numeric("mcap_ns_sa", { precision: 12, scale: 4 }),
    sourceFile: text("source_file").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("amc_valuation_daily_amc_date_idx").on(t.amcId, t.date)]
);

// One row per changed field whenever a re-uploaded file carries a different
// value for a date already stored -- the old value is kept here so any
// revision can be traced or reverted.
export const amcValuationRevision = pgTable(
  "amc_valuation_revision",
  {
    id: serial("id").primaryKey(),
    amcId: integer("amc_id")
      .notNull()
      .references(() => amcs.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    field: text("field").$type<"peCons" | "peSa" | "mcapNsCons" | "mcapNsSa">().notNull(),
    oldValue: numeric("old_value", { precision: 12, scale: 4 }),
    newValue: numeric("new_value", { precision: 12, scale: 4 }),
    sourceFile: text("source_file").notNull(),
    revisedAt: timestamp("revised_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("amc_valuation_revision_amc_date_idx").on(t.amcId, t.date)]
);

// The Saturday "AMC Weekly Update" (combined report on the 8 listed AMCs,
// built from the AMC Analytics tab): one row per week, keyed by the as-of
// trading day, uploaded by `agent-cli report publish` after the commentary
// passes its number check. Shown only on /admin. The list query must never
// select html / pdf_base64 / figures / commentary (Neon egress).
export const weeklyReport = pgTable(
  "weekly_report",
  {
    id: serial("id").primaryKey(),
    weekEnding: date("week_ending").notNull(),
    asOfDate: date("as_of_date").notNull(),
    html: text("html").notNull(),
    // Base64 text rather than bytea: simplest round trip through the Neon HTTP driver.
    pdfBase64: text("pdf_base64"),
    figures: jsonb("figures").$type<Record<string, unknown>>(),
    commentary: jsonb("commentary").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("weekly_report_week_ending_idx").on(t.weekEnding)]
);

// AMC Analytics → AUM Summary's Industry tab: AMFI's monthly report, "Net
// Assets Under Management as on <month-end>" (₹ Cr), summed by category
// across open-ended, close-ended and interval schemes -- the month-end
// anchors of the industry daily AUM (method from the RTA tracker,
// rta-live-aum-tracker d7502d0). One row per month. Seeded Apr 2022 → Oct
// 2026 from that tracker's data/amfi_anchors.json (built from the same
// AMFI files); later months are fetched by the daily cron
// (runIndustryAmfiAumIngestion). grand_total is AMFI's Grand Total, which
// leaves out domestic fund of funds; the five categories add up to it.
export const industryAmfiMonthAum = pgTable(
  "industry_amfi_month_aum",
  {
    id: serial("id").primaryKey(),
    // "YYYY-MM"
    reportMonth: text("report_month").notNull(),
    equityCr: numeric("equity_cr", { precision: 18, scale: 2 }).notNull(),
    hybridCr: numeric("hybrid_cr", { precision: 18, scale: 2 }).notNull(),
    solutionOrientedCr: numeric("solution_oriented_cr", { precision: 18, scale: 2 }).notNull(),
    // Index funds, ETFs (incl. gold / silver) and fund of funds investing overseas.
    othersCr: numeric("others_cr", { precision: 18, scale: 2 }).notNull(),
    // All debt-oriented schemes, incl. liquid and overnight funds.
    debtCr: numeric("debt_cr", { precision: 18, scale: 2 }).notNull(),
    liquidCr: numeric("liquid_cr", { precision: 18, scale: 2 }).notNull(),
    overnightCr: numeric("overnight_cr", { precision: 18, scale: 2 }).notNull(),
    grandTotalCr: numeric("grand_total_cr", { precision: 18, scale: 2 }).notNull(),
    sourceUrl: text("source_url").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("industry_amfi_month_aum_month_idx").on(t.reportMonth)]
);

// The modelled daily industry AUM built from those anchors and NIFTY 500
// (src/lib/aum/industry-amfi-model.ts), rewritten whole by the daily cron.
// The Industry tab computes the same series on read so today's live NIFTY
// 500 shows intraday; this table is the stored record for other readers.
export const industryAmfiDailyAum = pgTable(
  "industry_amfi_daily_aum",
  {
    id: serial("id").primaryKey(),
    snapshotDate: date("snapshot_date").notNull(),
    equityCr: numeric("equity_cr", { precision: 18, scale: 2 }).notNull(),
    // Equity + hybrid + solution-oriented.
    ehsCr: numeric("ehs_cr", { precision: 18, scale: 2 }).notNull(),
    exDebtCr: numeric("ex_debt_cr", { precision: 18, scale: 2 }).notNull(),
    debtCr: numeric("debt_cr", { precision: 18, scale: 2 }).notNull(),
    totalCr: numeric("total_cr", { precision: 18, scale: 2 }).notNull(),
    nifty500: numeric("nifty500", { precision: 18, scale: 4 }).notNull(),
    // "YYYY-MM": the month-end anchor this day ramps onto.
    segmentMonth: text("segment_month").notNull(),
    isAnchor: boolean("is_anchor").notNull(),
    // After the last stored AMFI month: index / debt-rate only, no ramp.
    isProvisional: boolean("is_provisional").notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("industry_amfi_daily_aum_date_idx").on(t.snapshotDate)]
);
