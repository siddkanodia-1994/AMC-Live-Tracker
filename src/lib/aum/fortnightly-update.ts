import { and, desc, eq, lte } from "drizzle-orm";
import { db } from "../db/client";
import { amcFortnightlyUpdate, amcListedStock, amcs } from "../db/schema";

// The amc_fortnightly_update store. Its tab is gone; AMC Analytics reads and
// edits each AMC's latest row (amc-analytics-inputs.ts), and the daily cron
// rolls every row forward below. summary / verdict* are retired: kept in the
// table and carried forward untouched, but nothing shows or edits them.

// ---------------------------------------------------------------------
// Manual fields -- exactly the amc_fortnightly_update columns, as plain
// numbers (null = never entered). One POST field name per key here.
// ---------------------------------------------------------------------
export interface FortnightlyManualFields {
  noOfSharesCr: number | null;
  patFy26aCr: number | null;
  patFy27eCr: number | null;
  patFy28eCr: number | null;
  targetPeBear: number | null;
  targetPeBase: number | null;
  targetPeBull: number | null;
  discountRateFy27Pct: number | null;
  discountRateFy26Pct: number | null;
  revenueFy28eCr: number | null;
  targetMcapSalesBear: number | null;
  targetMcapSalesBase: number | null;
  targetMcapSalesBull: number | null;
  sipAmcQtdValCr: number | null;
  sipAmcQtdPct: number | null;
  sipAmcPrevQValCr: number | null;
  sipAmcPrevQPct: number | null;
  sipAmcPrevQ2ValCr: number | null;
  sipAmcPrevQ2Pct: number | null;
  sipAmcYoyQValCr: number | null;
  sipAmcYoyQPct: number | null;
  sipAmcYoyQ2ValCr: number | null;
  sipAmcYoyQ2Pct: number | null;
  sipAmcLatestFy: number | null;
  sipAmcLatestQuarter: number | null;
  sipIndustryMtdValCr: number | null;
  sipIndustryPrevMValCr: number | null;
  sipIndustryPrevM2ValCr: number | null;
  sipIndustryYoyMValCr: number | null;
  sipIndustryYoyM2ValCr: number | null;
  sipIndustryQtrQtdValCr: number | null;
  sipIndustryQtrPrevQValCr: number | null;
  sipIndustryQtrPrevQ2ValCr: number | null;
  sipIndustryQtrYoyQValCr: number | null;
  sipIndustryQtrYoyQ2ValCr: number | null;
  amcScoreAnchorDate: string | null;
  summary: string | null;
  verdictOverride: VerdictOverrideValue | null;
  // The analyst's own free-typed verdict label -- only meaningful when
  // verdictOverride === "custom"; see getEffectiveVerdictLabel below.
  verdictCustomText: string | null;
}

export const VERDICT_TIERS = ["buy", "accumulate", "hold", "reduce", "sell"] as const;
export type VerdictTier = (typeof VERDICT_TIERS)[number];
// verdictOverride's own type -- one of the 5 fixed tiers, or "custom" to
// signal "use verdictCustomText instead". Deliberately NOT folded into
// VerdictTier itself: computeAutoVerdict's auto-suggestion can never be
// "custom" (that only ever comes from a manual override), and the 5-tier
// color maps/threshold logic stay a closed, literal 5-value enum.
export type VerdictOverrideValue = VerdictTier | "custom";

export const MANUAL_FIELD_NAMES = [
  "noOfSharesCr",
  "patFy26aCr",
  "patFy27eCr",
  "patFy28eCr",
  "targetPeBear",
  "targetPeBase",
  "targetPeBull",
  "discountRateFy27Pct",
  "discountRateFy26Pct",
  "revenueFy28eCr",
  "targetMcapSalesBear",
  "targetMcapSalesBase",
  "targetMcapSalesBull",
  "sipAmcQtdValCr",
  "sipAmcQtdPct",
  "sipAmcPrevQValCr",
  "sipAmcPrevQPct",
  "sipAmcPrevQ2ValCr",
  "sipAmcPrevQ2Pct",
  "sipAmcYoyQValCr",
  "sipAmcYoyQPct",
  "sipAmcYoyQ2ValCr",
  "sipAmcYoyQ2Pct",
  "sipAmcLatestFy",
  "sipAmcLatestQuarter",
  "sipIndustryMtdValCr",
  "sipIndustryPrevMValCr",
  "sipIndustryPrevM2ValCr",
  "sipIndustryYoyMValCr",
  "sipIndustryYoyM2ValCr",
  "sipIndustryQtrQtdValCr",
  "sipIndustryQtrPrevQValCr",
  "sipIndustryQtrPrevQ2ValCr",
  "sipIndustryQtrYoyQValCr",
  "sipIndustryQtrYoyQ2ValCr",
  "amcScoreAnchorDate",
  "summary",
  "verdictOverride",
  "verdictCustomText",
] as const satisfies readonly (keyof FortnightlyManualFields)[];

export type FortnightlyFieldName = (typeof MANUAL_FIELD_NAMES)[number];

const EMPTY_MANUAL: FortnightlyManualFields = Object.fromEntries(
  MANUAL_FIELD_NAMES.map((k) => [k, null])
) as unknown as FortnightlyManualFields;

function toNum(v: string | null): number | null {
  return v === null ? null : Number(v);
}

function rowToManualFields(row: typeof amcFortnightlyUpdate.$inferSelect): FortnightlyManualFields {
  return {
    noOfSharesCr: toNum(row.noOfSharesCr),
    patFy26aCr: toNum(row.patFy26aCr),
    patFy27eCr: toNum(row.patFy27eCr),
    patFy28eCr: toNum(row.patFy28eCr),
    targetPeBear: toNum(row.targetPeBear),
    targetPeBase: toNum(row.targetPeBase),
    targetPeBull: toNum(row.targetPeBull),
    discountRateFy27Pct: toNum(row.discountRateFy27Pct),
    discountRateFy26Pct: toNum(row.discountRateFy26Pct),
    revenueFy28eCr: toNum(row.revenueFy28eCr),
    targetMcapSalesBear: toNum(row.targetMcapSalesBear),
    targetMcapSalesBase: toNum(row.targetMcapSalesBase),
    targetMcapSalesBull: toNum(row.targetMcapSalesBull),
    sipAmcQtdValCr: toNum(row.sipAmcQtdValCr),
    sipAmcQtdPct: toNum(row.sipAmcQtdPct),
    sipAmcPrevQValCr: toNum(row.sipAmcPrevQValCr),
    sipAmcPrevQPct: toNum(row.sipAmcPrevQPct),
    sipAmcPrevQ2ValCr: toNum(row.sipAmcPrevQ2ValCr),
    sipAmcPrevQ2Pct: toNum(row.sipAmcPrevQ2Pct),
    sipAmcYoyQValCr: toNum(row.sipAmcYoyQValCr),
    sipAmcYoyQPct: toNum(row.sipAmcYoyQPct),
    sipAmcYoyQ2ValCr: toNum(row.sipAmcYoyQ2ValCr),
    sipAmcYoyQ2Pct: toNum(row.sipAmcYoyQ2Pct),
    sipAmcLatestFy: toNum(row.sipAmcLatestFy),
    sipAmcLatestQuarter: toNum(row.sipAmcLatestQuarter),
    sipIndustryMtdValCr: toNum(row.sipIndustryMtdValCr),
    sipIndustryPrevMValCr: toNum(row.sipIndustryPrevMValCr),
    sipIndustryPrevM2ValCr: toNum(row.sipIndustryPrevM2ValCr),
    sipIndustryYoyMValCr: toNum(row.sipIndustryYoyMValCr),
    sipIndustryYoyM2ValCr: toNum(row.sipIndustryYoyM2ValCr),
    sipIndustryQtrQtdValCr: toNum(row.sipIndustryQtrQtdValCr),
    sipIndustryQtrPrevQValCr: toNum(row.sipIndustryQtrPrevQValCr),
    sipIndustryQtrPrevQ2ValCr: toNum(row.sipIndustryQtrPrevQ2ValCr),
    sipIndustryQtrYoyQValCr: toNum(row.sipIndustryQtrYoyQValCr),
    sipIndustryQtrYoyQ2ValCr: toNum(row.sipIndustryQtrYoyQ2ValCr),
    amcScoreAnchorDate: row.amcScoreAnchorDate,
    summary: row.summary,
    verdictOverride: isVerdictOverrideValue(row.verdictOverride) ? row.verdictOverride : null,
    verdictCustomText: row.verdictCustomText,
  };
}

function isVerdictOverrideValue(v: string | null): v is VerdictOverrideValue {
  return v !== null && ((VERDICT_TIERS as readonly string[]).includes(v) || v === "custom");
}

// ---------------------------------------------------------------------
// Snapshot listing / lookup
// ---------------------------------------------------------------------

export interface EligibleAmc {
  amcId: number;
  slug: string;
  overviewName: string;
}

/** The 8 amc_listed_stock AMCs this tab is scoped to, for the AMC switcher and the multi-AMC download picker. */
export async function getFortnightlyEligibleAmcs(): Promise<EligibleAmc[]> {
  const rows = await db
    .select({ amcId: amcListedStock.amcId, slug: amcs.slug, overviewName: amcs.overviewName })
    .from(amcListedStock)
    .innerJoin(amcs, eq(amcListedStock.amcId, amcs.id));
  return rows.sort((a, b) => a.overviewName.localeCompare(b.overviewName));
}

async function getMostRecentSnapshotOnOrBefore(
  amcId: number,
  asOfDate: string
): Promise<typeof amcFortnightlyUpdate.$inferSelect | null> {
  const [row] = await db
    .select()
    .from(amcFortnightlyUpdate)
    .where(and(eq(amcFortnightlyUpdate.amcId, amcId), lte(amcFortnightlyUpdate.asOfDate, asOfDate)))
    .orderBy(desc(amcFortnightlyUpdate.asOfDate))
    .limit(1);
  return row ?? null;
}

/** Creates a new dated snapshot, copying forward the most recent prior entry's manual values (or blank if there is none). */
export async function createFortnightlySnapshot(amcId: number, asOfDate: string): Promise<void> {
  const prior = await getMostRecentSnapshotOnOrBefore(amcId, asOfDate);
  const carryForward = prior ? rowToManualFields(prior) : EMPTY_MANUAL;
  // Unlike every other manual field, the AMC Score anchor date deliberately
  // does NOT carry forward -- it's a one-off override (e.g. to look at an
  // older snapshot), so it would otherwise go stale and silently keep
  // applying fortnight after fortnight. Each new snapshot starts back at
  // the auto-detected default (the latest amc_scores snapshot).
  //
  // The SIP Industry "latest available" anchor used to live here too, but
  // is now a single GLOBAL setting (sip_industry_anchor_month in
  // app_settings, see getSipIndustryAnchorOverride/setSipIndustryAnchorOverride
  // below) rather than a per-AMC-row field -- it's industry-wide data, the
  // same for every AMC, so a per-row override meant repeating the same fix
  // 8 times and losing it on every new snapshot. The global setting is
  // untouched by snapshot creation entirely.
  carryForward.amcScoreAnchorDate = null;
  await db
    .insert(amcFortnightlyUpdate)
    .values({ amcId, asOfDate, ...toDbValues(carryForward) })
    .onConflictDoNothing({ target: [amcFortnightlyUpdate.amcId, amcFortnightlyUpdate.asOfDate] });
}

/**
 * Cron step: auto-creates today's fortnightly snapshot row for every
 * eligible AMC, carrying forward manual fields the same way the "+ New
 * fortnightly update" button does. Idempotent (onConflictDoNothing), safe
 * to call every day even if some/all AMCs already have today's row.
 */
export async function createDailyFortnightlySnapshots(asOfDate: string): Promise<number> {
  const amcList = await getFortnightlyEligibleAmcs();
  for (const amc of amcList) {
    await createFortnightlySnapshot(amc.amcId, asOfDate);
  }
  return amcList.length;
}

function toDbValues(fields: FortnightlyManualFields): Record<string, string | null> {
  return Object.fromEntries(
    MANUAL_FIELD_NAMES.map((k) => [k, fields[k] === null ? null : String(fields[k])])
  );
}

export async function saveFortnightlyField(
  amcId: number,
  asOfDate: string,
  field: FortnightlyFieldName,
  value: number | string | null
): Promise<void> {
  const dbValue = value === null ? null : String(value);
  await db
    .insert(amcFortnightlyUpdate)
    .values({ amcId, asOfDate, [field]: dbValue })
    .onConflictDoUpdate({
      target: [amcFortnightlyUpdate.amcId, amcFortnightlyUpdate.asOfDate],
      set: { [field]: dbValue, updatedAt: new Date() },
    });
}
