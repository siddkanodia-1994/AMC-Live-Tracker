import { asc, eq, sql } from "drizzle-orm";
import { db } from "../db/client";
import { appSettings, indexDailyLevel, industryAmfiDailyAum, industryAmfiMonthAum } from "../db/schema";
import type { AmfiMonthAum } from "./industry-amfi-aum";
import { INDUSTRY_DEBT_GROWTH_RATE, isDebtRate, toModelAnchors, type IndustryAmfiAumResponse } from "./industry-amfi-series";
import { buildAumDaily } from "./industry-amfi-model";

// DB side of the AUM Summary Industry tab: the AMFI month-end anchors, the
// NIFTY 500 levels this app already stores (index_daily_level only has rows
// for real trading days, and today's row moves with the live poll), and the
// modelled daily series built from them.

const NIFTY_500 = "NIFTY_500";
const DEBT_RATE_KEY = "industry_debt_growth_rate";

/** The owner's debt growth rate (fraction); the default until one is saved. */
export async function getIndustryDebtRate(): Promise<number> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, DEBT_RATE_KEY));
  const v = row ? Number(row.value) : NaN;
  return isDebtRate(v) ? v : INDUSTRY_DEBT_GROWTH_RATE;
}

export async function setIndustryDebtRate(rate: number): Promise<void> {
  const value = String(rate);
  await db
    .insert(appSettings)
    .values({ key: DEBT_RATE_KEY, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
}

export async function getAmfiMonthAum(): Promise<AmfiMonthAum[]> {
  const rows = await db.select().from(industryAmfiMonthAum).orderBy(asc(industryAmfiMonthAum.reportMonth));
  return rows.map((r) => ({
    reportMonth: r.reportMonth,
    equityCr: Number(r.equityCr),
    hybridCr: Number(r.hybridCr),
    solutionOrientedCr: Number(r.solutionOrientedCr),
    othersCr: Number(r.othersCr),
    debtCr: Number(r.debtCr),
    liquidCr: Number(r.liquidCr),
    overnightCr: Number(r.overnightCr),
    grandTotalCr: Number(r.grandTotalCr),
    sourceUrl: r.sourceUrl,
  }));
}

export async function upsertAmfiMonthAum(r: AmfiMonthAum): Promise<void> {
  const values = {
    reportMonth: r.reportMonth,
    equityCr: String(r.equityCr),
    hybridCr: String(r.hybridCr),
    solutionOrientedCr: String(r.solutionOrientedCr),
    othersCr: String(r.othersCr),
    debtCr: String(r.debtCr),
    liquidCr: String(r.liquidCr),
    overnightCr: String(r.overnightCr),
    grandTotalCr: String(r.grandTotalCr),
    sourceUrl: r.sourceUrl,
  };
  const { reportMonth: _key, ...set } = values;
  void _key;
  await db
    .insert(industryAmfiMonthAum)
    .values(values)
    .onConflictDoUpdate({ target: industryAmfiMonthAum.reportMonth, set: { ...set, fetchedAt: sql`now()` } });
}

/** The model's inputs: stored anchors, every stored NIFTY 500 level (today's live one included) and the owner's debt rate. */
export async function getIndustryAmfiInputs(): Promise<IndustryAmfiAumResponse & { months: AmfiMonthAum[] }> {
  const [months, levels, debtRate] = await Promise.all([
    getAmfiMonthAum(),
    db
      .select({ d: indexDailyLevel.snapshotDate, close: sql<number>`${indexDailyLevel.levelValue}::float` })
      .from(indexDailyLevel)
      .where(eq(indexDailyLevel.indexKey, NIFTY_500))
      .orderBy(asc(indexDailyLevel.snapshotDate)),
    getIndustryDebtRate(),
  ]);
  return { months, anchors: toModelAnchors(months), closes: levels.map((l) => ({ d: String(l.d), close: Number(l.close) })), debtRate };
}

/** Rewrite industry_amfi_daily_aum from the model (cron). Returns the rows written. */
export async function rebuildIndustryAmfiDaily(): Promise<{ days: number; from: string | null; to: string | null; provisionalFrom: string | null; flags: string[]; warnings?: string[] }> {
  const inputs = await getIndustryAmfiInputs();
  const b = buildAumDaily(inputs.anchors, inputs.closes, inputs.debtRate);
  const r2 = (x: number) => String(Math.round(x * 100) / 100);
  const rows = b.rows.map((r) => ({
    snapshotDate: r.d,
    equityCr: r2(r.equity),
    ehsCr: r2(r.ehs),
    exDebtCr: r2(r.ex_debt),
    debtCr: r2(r.debt),
    totalCr: r2(r.total),
    nifty500: String(r.nifty500),
    segmentMonth: r.segment_month,
    isAnchor: r.is_anchor,
    isProvisional: r.is_provisional,
  }));
  for (let i = 0; i < rows.length; i += 500) {
    await db
      .insert(industryAmfiDailyAum)
      .values(rows.slice(i, i + 500))
      .onConflictDoUpdate({
        target: industryAmfiDailyAum.snapshotDate,
        set: {
          equityCr: sql`excluded.equity_cr`,
          ehsCr: sql`excluded.ehs_cr`,
          exDebtCr: sql`excluded.ex_debt_cr`,
          debtCr: sql`excluded.debt_cr`,
          totalCr: sql`excluded.total_cr`,
          nifty500: sql`excluded.nifty500`,
          segmentMonth: sql`excluded.segment_month`,
          isAnchor: sql`excluded.is_anchor`,
          isProvisional: sql`excluded.is_provisional`,
          computedAt: sql`now()`,
        },
      });
  }
  // Drop days the model no longer produces (outside its range).
  if (rows.length) {
    await db
      .delete(industryAmfiDailyAum)
      .where(sql`${industryAmfiDailyAum.snapshotDate} < ${rows[0].snapshotDate} or ${industryAmfiDailyAum.snapshotDate} > ${rows[rows.length - 1].snapshotDate}`);
  }
  const prov = b.rows.find((r) => r.is_provisional);
  return { days: rows.length, from: rows[0]?.snapshotDate ?? null, to: rows.at(-1)?.snapshotDate ?? null, provisionalFrom: prov?.d ?? null, flags: b.flags, warnings: b.flags.length ? b.flags : undefined };
}
