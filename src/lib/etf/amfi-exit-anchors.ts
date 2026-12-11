// Gold/Silver ETF month-end (exit) AUM anchors, straight from AMFI.
//
// Source: AMFI's fund-performance API (Other > Index Funds ETFs), the same
// data the CRISIL "Index Funds" export and the SCORE dashboard are built
// from, but pulled for the CALENDAR month-end instead of whatever date a
// hand-downloaded file happened to carry. An ETF that publishes a weekend NAV
// (SBI, Axis) gets its anchor on the calendar day; every other scheme gets it
// on its own last NAV day of the month (e.g. Friday 28-Nov-2025). AMFI's
// rows are exact-date: asking for a Sunday returns only the schemes that
// have a Sunday NAV, so the loader walks back day by day and keeps the
// first (latest) row it sees for each scheme.
//
// Only the anchors change. Daily values between two anchors are still the
// scheme's own NAV change plus one even daily flow that lands exactly on the
// next anchor (computeEtfHistoricalAumEstimatesForScheme), so the month-end
// exit always equals AMFI's figure and the days in between keep today's
// method.
//
// The pure helpers below take their I/O as arguments so they're testable
// without a DB or network; runEtfAmfiExitAnchorLoad wires in the real ones.

import { and, asc, eq, gte, inArray, like, sql } from "drizzle-orm";
import { db } from "../db/client";
import { etfExitAumAnchor, etfSchemes } from "../db/schema";
import { classifyCrisilName } from "./crisil-name-map";
import { fetchFullNavHistory } from "./tigzig-client";
import { computeEtfHistoricalAumEstimatesForScheme } from "./historical-backfill";

export const AMFI_GATEWAY = "https://www.amfiindia.com/gateway/pollingsebi/api/amfi";
const OTHER_CATEGORY = 5; // AMFI "Other"
const INDEX_FUNDS_ETFS_SUBCATEGORY = 38; // AMFI "Index Funds ETFs"
export const AMFI_SOURCE_PREFIX = "amfi-api:fundperformance";

/** First month reloaded from AMFI (the audit of 2026-12-11 covered Oct-25 onward). */
export const FIRST_AMFI_ANCHOR_MONTH = "2025-10";
/** Months re-pulled every run so AMFI's later revisions (e.g. Kotak Jun-26) are picked up. */
export const REVISION_WINDOW_MONTHS = 2;
/** A day with at least this many Gold/Silver ETF rows is a normal trading day (weekend days return 2-6). */
const FULL_DAY_MIN_ROWS = 10;
const MAX_DAYS_BACK = 7;
/** Anchors that move by less than this (Rs cr) are treated as unchanged. */
const CHANGE_TOLERANCE_CR = 0.005;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface AmfiEtfRow {
  schemeName: string;
  navDate: string; // ISO yyyy-mm-dd
  aumCr: number;
}

/** "2026-11-30" -> "30-Nov-2026", AMFI's reportDate format. */
export function toAmfiDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}-${MONTHS[Number(m) - 1]}-${y}`;
}

/** "30-Nov-2026" -> "2026-11-30". Returns null for anything else. */
export function fromAmfiDate(s: string | null | undefined): string | null {
  const m = String(s ?? "").trim().match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (!m) return null;
  const mi = MONTHS.findIndex((x) => x.toLowerCase() === m[2].toLowerCase());
  if (mi < 0) return null;
  return `${m[3]}-${String(mi + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

/** "2026-02" -> "2026-02-28" */
export function calendarMonthEnd(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/** Every "YYYY-MM" from `from` to `to`, inclusive. */
export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let ym = from; ym <= to; ym = shiftMonth(ym, 1)) out.push(ym);
  return out;
}

/**
 * Months a scheduled run should (re)load: every month since
 * FIRST_AMFI_ANCHOR_MONTH that hasn't been loaded from AMFI yet (so the
 * first run after deploy does the full reload), plus the last
 * REVISION_WINDOW_MONTHS completed months every time (AMFI revises).
 * Only completed months -- the current month's end hasn't happened yet.
 */
export function monthsToLoad(todayIst: string, loadedMonths: ReadonlySet<string>, firstMonth = FIRST_AMFI_ANCHOR_MONTH): string[] {
  const lastCompleted = shiftMonth(todayIst.slice(0, 7), -1);
  if (lastCompleted < firstMonth) return [];
  const all = monthRange(firstMonth, lastCompleted);
  const revisionFrom = shiftMonth(lastCompleted, -(REVISION_WINDOW_MONTHS - 1));
  return all.filter((ym) => !loadedMonths.has(ym) || ym >= revisionFrom);
}

/** True for AMFI names that are Gold/Silver ETFs rather than FoFs or index funds. */
export function looksLikeGoldSilverEtf(name: string): boolean {
  return /gold|silver/i.test(name) && !/fund of fund|\bfof\b|index fund|passive|savings/i.test(name);
}

/**
 * Month-end rows for one month: starts at the calendar month-end and walks
 * back a day at a time, keeping the first (latest) row per scheme, until a
 * normal trading day has been read. `fetchDay` returns AMFI's rows for one
 * date (already filtered to Gold/Silver ETFs); rows dated anything other
 * than the requested day are ignored.
 */
export async function collectMonthEndRows(ym: string, fetchDay: (iso: string) => Promise<AmfiEtfRow[]>): Promise<{ rows: AmfiEtfRow[]; daysRead: string[] }> {
  const byName = new Map<string, AmfiEtfRow>();
  const daysRead: string[] = [];
  let day = calendarMonthEnd(ym);
  for (let i = 0; i < MAX_DAYS_BACK; i++, day = addDays(day, -1)) {
    const rows = (await fetchDay(day)).filter((r) => r.navDate === day);
    daysRead.push(day);
    for (const r of rows) if (!byName.has(r.schemeName)) byName.set(r.schemeName, r);
    if (rows.length >= FULL_DAY_MIN_ROWS) break;
  }
  return { rows: [...byName.values()], daysRead };
}

interface AmfiFundPerformanceRecord {
  schemeName?: string;
  navDate?: string;
  dailyAUM?: number | null;
}

/** AMFI's Gold/Silver ETF rows for one date. Retries AMFI's intermittent 5xx. */
export async function fetchAmfiGoldSilverDay(iso: string, fetchImpl: typeof fetch = fetch): Promise<AmfiEtfRow[]> {
  const body = JSON.stringify({ maturityType: 1, category: OTHER_CATEGORY, subCategory: INDEX_FUNDS_ETFS_SUBCATEGORY, mfid: 0, reportDate: toAmfiDate(iso) });
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetchImpl(`${AMFI_GATEWAY}/fundperformance`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" },
        body,
      });
      if (res.status >= 500) throw new Error(`AMFI fundperformance ${res.status}`);
      if (!res.ok) throw Object.assign(new Error(`AMFI fundperformance ${res.status}`), { permanent: true });
      const json = (await res.json()) as { data?: AmfiFundPerformanceRecord[] | null };
      const out: AmfiEtfRow[] = [];
      for (const r of json.data ?? []) {
        const name = String(r.schemeName ?? "").trim();
        const navDate = fromAmfiDate(r.navDate);
        const aum = typeof r.dailyAUM === "number" ? r.dailyAUM : Number(r.dailyAUM);
        if (!name || !navDate || !Number.isFinite(aum) || aum <= 0 || !looksLikeGoldSilverEtf(name)) continue;
        out.push({ schemeName: name, navDate, aumCr: aum });
      }
      return out;
    } catch (err) {
      lastErr = err;
      if ((err as { permanent?: boolean }).permanent) break;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export interface AnchorChange {
  slug: string;
  anchorDate: string;
  beforeCr: number | null;
  afterCr: number;
}

export interface EtfAmfiExitAnchorResult {
  months: string[];
  anchorsWritten: number;
  changes: AnchorChange[];
  schemesRebuilt: number;
  rowsRebuilt: number;
  warnings: string[];
}

/**
 * Loads AMFI month-end anchors for `months` (default: monthsToLoad), upserts
 * them into etf_exit_aum_anchor, and rebuilds the daily estimate for every
 * scheme whose anchors changed -- only from the segment before its earliest
 * change, so an ordinary day with no change costs a few AMFI calls and no
 * NAV fetch at all.
 */
export async function runEtfAmfiExitAnchorLoad(opts: { todayIst: string; months?: string[]; fetchImpl?: typeof fetch }): Promise<EtfAmfiExitAnchorResult> {
  const warnings: string[] = [];

  let months = opts.months;
  if (!months) {
    const loaded = await db
      .selectDistinct({ ym: sql<string>`to_char(${etfExitAumAnchor.anchorDate}, 'YYYY-MM')` })
      .from(etfExitAumAnchor)
      .where(like(etfExitAumAnchor.sourceFile, `${AMFI_SOURCE_PREFIX}%`));
    months = monthsToLoad(opts.todayIst, new Set(loaded.map((r) => r.ym)));
  }
  if (months.length === 0) return { months, anchorsWritten: 0, changes: [], schemesRebuilt: 0, rowsRebuilt: 0, warnings };

  const schemes = await db.select({ id: etfSchemes.id, slug: etfSchemes.slug, schemeCode: etfSchemes.schemeCode }).from(etfSchemes);
  const schemeBySlug = new Map(schemes.map((s) => [s.slug, s]));
  const slugById = new Map(schemes.map((s) => [s.id, s.slug]));

  const toWrite: (typeof etfExitAumAnchor.$inferInsert)[] = [];
  const unknown = new Set<string>();
  for (const ym of months) {
    const { rows, daysRead } = await collectMonthEndRows(ym, (iso) => fetchAmfiGoldSilverDay(iso, opts.fetchImpl));
    if (rows.length < FULL_DAY_MIN_ROWS) {
      warnings.push(`${ym}: AMFI returned only ${rows.length} Gold/Silver ETF rows (read ${daysRead.join(", ")}) -- month skipped, will retry`);
      continue;
    }
    const seen = new Set<number>();
    for (const r of rows) {
      const c = classifyCrisilName(r.schemeName);
      if (c.type === "excluded") continue;
      if (c.type === "unknown") {
        unknown.add(r.schemeName);
        continue;
      }
      const scheme = schemeBySlug.get(c.schemeSlug);
      if (!scheme) {
        warnings.push(`${ym}: "${r.schemeName}" maps to slug ${c.schemeSlug}, which has no etf_schemes row`);
        continue;
      }
      if (seen.has(scheme.id)) {
        warnings.push(`${ym}: two AMFI rows map to ${c.schemeSlug} -- kept the first`);
        continue;
      }
      seen.add(scheme.id);
      toWrite.push({ schemeId: scheme.id, anchorDate: r.navDate, exitAumCr: String(r.aumCr), sourceFile: `${AMFI_SOURCE_PREFIX}:${toAmfiDate(r.navDate)}` });
    }
  }
  if (unknown.size > 0) {
    warnings.push(`Unmapped AMFI Gold/Silver ETF name(s), add to data/etf-crisil-name-map.json: ${[...unknown].join("; ")}`);
  }
  if (toWrite.length === 0) return { months, anchorsWritten: 0, changes: [], schemesRebuilt: 0, rowsRebuilt: 0, warnings };

  // Compare with what's stored, so only real changes trigger a rebuild.
  const schemeIds = [...new Set(toWrite.map((a) => a.schemeId))];
  const dates = [...new Set(toWrite.map((a) => a.anchorDate))];
  const existing = await db
    .select({ schemeId: etfExitAumAnchor.schemeId, anchorDate: etfExitAumAnchor.anchorDate, exitAumCr: etfExitAumAnchor.exitAumCr })
    .from(etfExitAumAnchor)
    .where(and(inArray(etfExitAumAnchor.schemeId, schemeIds), inArray(etfExitAumAnchor.anchorDate, dates)));
  const existingByKey = new Map(existing.map((e) => [`${e.schemeId}|${e.anchorDate}`, Number(e.exitAumCr)]));

  const changes: AnchorChange[] = [];
  const earliestChangeBySchemeId = new Map<number, string>();
  for (const a of toWrite) {
    const before = existingByKey.get(`${a.schemeId}|${a.anchorDate}`) ?? null;
    const after = Number(a.exitAumCr);
    if (before !== null && Math.abs(before - after) < CHANGE_TOLERANCE_CR) continue;
    changes.push({ slug: slugById.get(a.schemeId)!, anchorDate: a.anchorDate, beforeCr: before, afterCr: after });
    const prev = earliestChangeBySchemeId.get(a.schemeId);
    if (!prev || a.anchorDate < prev) earliestChangeBySchemeId.set(a.schemeId, a.anchorDate);
  }

  for (let i = 0; i < toWrite.length; i += 500) {
    await db
      .insert(etfExitAumAnchor)
      .values(toWrite.slice(i, i + 500))
      .onConflictDoUpdate({
        target: [etfExitAumAnchor.schemeId, etfExitAumAnchor.anchorDate],
        set: { exitAumCr: sql`excluded.exit_aum_cr`, sourceFile: sql`excluded.source_file` },
      });
  }

  // Rebuild the daily estimate for changed schemes, from the anchor just
  // before each scheme's earliest change (that segment's flow changes too).
  let schemesRebuilt = 0;
  let rowsRebuilt = 0;
  if (earliestChangeBySchemeId.size > 0) {
    const changedIds = [...earliestChangeBySchemeId.keys()];
    const anchorRows = await db
      .select({ schemeId: etfExitAumAnchor.schemeId, anchorDate: etfExitAumAnchor.anchorDate })
      .from(etfExitAumAnchor)
      .where(inArray(etfExitAumAnchor.schemeId, changedIds))
      .orderBy(asc(etfExitAumAnchor.anchorDate));
    const rebuildFrom = new Map<number, { navFrom: string; segmentsFrom: string; to: string }>();
    for (const id of changedIds) {
      const dts = anchorRows.filter((r) => r.schemeId === id).map((r) => r.anchorDate);
      const earliest = earliestChangeBySchemeId.get(id)!;
      const before = dts.filter((d) => d < earliest);
      rebuildFrom.set(id, { navFrom: before.length ? before[before.length - 1] : earliest, segmentsFrom: earliest, to: dts[dts.length - 1] });
    }
    const navFrom = [...rebuildFrom.values()].reduce((m, r) => (r.navFrom < m ? r.navFrom : m), "9999-12-31");
    const navTo = [...rebuildFrom.values()].reduce((m, r) => (r.to > m ? r.to : m), "0000-01-01");
    const navMap = await fetchFullNavHistory(
      changedIds.map((id) => schemes.find((s) => s.id === id)!.schemeCode),
      navFrom,
      navTo
    );
    for (const id of changedIds) {
      const scheme = schemes.find((s) => s.id === id)!;
      const nav = (navMap.get(scheme.schemeCode) ?? []).filter((n) => n.date >= rebuildFrom.get(id)!.navFrom);
      if (nav.length === 0) {
        warnings.push(`${scheme.slug}: no NAV history from TigZig -- daily estimate not rebuilt`);
        continue;
      }
      const r = await computeEtfHistoricalAumEstimatesForScheme(
        id,
        nav.map((n) => ({ date: n.date, nav: n.nav })),
        { segmentsEndingOnOrAfter: rebuildFrom.get(id)!.segmentsFrom }
      );
      schemesRebuilt++;
      rowsRebuilt += r.rowsWritten;
      for (const w of r.warnings) warnings.push(`${scheme.slug}: ${w}`);
    }
  }

  return { months, anchorsWritten: toWrite.length, changes, schemesRebuilt, rowsRebuilt, warnings };
}

/** Before/after Gold and Silver totals of the stored month-end anchors (for the reload summary). */
export async function anchorTotalsByMonthEnd(fromMonth: string): Promise<{ month: string; gold: number; silver: number }[]> {
  const rows = await db
    .select({ assetClass: etfSchemes.assetClass, schemeId: etfExitAumAnchor.schemeId, anchorDate: etfExitAumAnchor.anchorDate, exitAumCr: etfExitAumAnchor.exitAumCr })
    .from(etfExitAumAnchor)
    .innerJoin(etfSchemes, eq(etfSchemes.id, etfExitAumAnchor.schemeId))
    .where(gte(etfExitAumAnchor.anchorDate, `${fromMonth}-01`));
  // Last anchor per scheme per month.
  const last = new Map<string, { month: string; cls: string; date: string; aum: number }>();
  for (const r of rows) {
    const month = r.anchorDate.slice(0, 7);
    const key = `${r.schemeId}|${month}`;
    const cur = last.get(key);
    if (!cur || r.anchorDate > cur.date) last.set(key, { month, cls: r.assetClass, date: r.anchorDate, aum: Number(r.exitAumCr) });
  }
  const totals = new Map<string, { gold: number; silver: number }>();
  for (const v of last.values()) {
    const t = totals.get(v.month) ?? { gold: 0, silver: 0 };
    if (v.cls === "silver") t.silver += v.aum;
    else t.gold += v.aum;
    totals.set(v.month, t);
  }
  return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, t]) => ({ month, gold: Math.round(t.gold), silver: Math.round(t.silver) }));
}
