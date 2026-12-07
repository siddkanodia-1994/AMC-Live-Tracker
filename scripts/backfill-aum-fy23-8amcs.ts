// One-off: completes FY23 (1 Apr 2022 - 31 Mar 2023) in the 8 listed AMCs'
// modelled daily equity AUM, which until now started on 2 Jan 2023 (the
// first month after the earliest anchor, Dec-2022).
//
// What it does, for each of the 8 amc_listed_stock AMCs:
//   1. Adds monthly exit equity AUM anchors for Mar-2022 .. Nov-2022.
//   2. Corrects the Feb-2023 anchor, which was understated by 10-25%.
//   3. Recomputes amc_historical_aum_estimate for 2022-04-01 .. 2023-03-31
//      with the usual NIFTY_500 compounding + ramp (historical-backfill.ts),
//      ignoring the share-price floor (AUM-only, like the Jan-2023 backfill).
//
// Source of every anchor: AMFI's fund-performance data ("Daily AUM (Cr.)",
// the 12 active equity sub-categories, summed per AMC by the scheme name's
// first word) -- the same source and summing rule as the existing Dec-2022+
// anchors, which match the user's `3 Year AMFI Data/AMC_ALL_DATA.xlsx`
// ("AMC - Equity") to the rupee crore.
//   - Apr..Sep-2022, Nov-2022: AMC_ALL_DATA.xlsx as is.
//   - Oct-2022: that month's folder has no Sectoral file, so Sectoral was
//     re-fetched from AMFI (31-Oct-2022) and added back. AMFI today lists
//     two fewer UTI sectoral schemes (India Consumer, Transportation) than
//     the 2022 files did, so UTI's Sectoral is scaled by Sep-2022's
//     file/AMFI ratio (7,900 / 5,509).
//   - Feb-2023: that month's Large Cap file is truncated (9 of ~38 rows), so
//     Large Cap was re-fetched from AMFI (28-Feb-2023) and swapped in.
//   - Mar-2022: no folder exists, so all 12 sub-categories were fetched from
//     AMFI (31-Mar-2022); UTI scaled by Apr-2022's file/AMFI ratio
//     (64,064 / 61,995) for the same reason as above.
//
// index_daily_level's NIFTY_500 starts on 1 Apr 2022, one day short of the
// Mar-2022 anchor the April segment compounds from, so March 2022's closes
// are fetched from DHAN (same source as backfill-index-levels.ts's
// gap-fill). A dry run only holds them in memory; --apply stores them.
//
// Default is a DRY RUN: reads only, prints FY23 before/after per AMC and
// writes nothing. Pass --apply to upsert the anchors and the daily rows.
//
//   npx dotenv -e .env.local -- tsx scripts/backfill-aum-fy23-8amcs.ts
//   npx dotenv -e .env.local -- tsx scripts/backfill-aum-fy23-8amcs.ts --apply
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { db } from "../src/lib/db/client";
import { amcs, amcHistoricalAumAnchor, amcListedStock, indexDailyLevel } from "../src/lib/db/schema";
import { computeHistoricalAumEstimates, resolveMonthEndTradingDate, type HistoricalAumAnchorInput } from "../src/lib/aum/historical-backfill";
import { getAmcAumHistory, type AumHistoryPoint } from "../src/lib/aum/history";
import { lastDayOfReportMonth } from "../src/lib/aum/report-period";
import { LEDGER_SPECIAL_SESSIONS } from "../src/lib/aum/period-ledger-rows";
import { fetchHistoricalCloses } from "../src/lib/dhan/historical-client";
import { INDEX_SECURITY_IDS } from "../src/lib/dhan/indices";
import { writeIndexDailyLevelRows } from "../src/lib/aum/index-level-store";

const APPLY = process.argv.includes("--apply");
const MIN_DATE = "2022-04-01";
const MAX_DATE = "2023-03-31";

const MONTHS = ["2022-03", "2022-04", "2022-05", "2022-06", "2022-07", "2022-08", "2022-09", "2022-10", "2022-11", "2023-02"] as const;

// ₹ Cr, in MONTHS order. 2023-02 replaces the existing (understated) anchor.
const ANCHORS: Record<string, number[]> = {
  "hdfc-mutual-fund": [118906, 119968, 116609, 112435, 126234, 132589, 130720, 136987, 141843, 142888],
  "aditya-birla-sun-life-mutual-fund": [90551, 89137, 89146, 85308, 93149, 96065, 93132, 96298, 98156, 92425],
  "icici-prudential-mutual-fund": [125082, 123848, 123824, 120449, 142632, 146341, 144257, 151859, 156021, 152275],
  "sbi-mutual-fund": [132359, 131990, 129572, 126264, 138632, 145587, 145042, 151429, 154754, 151287],
  "nippon-india-mutual-fund": [102926, 102901, 98913, 95820, 105740, 115058, 114816, 118772, 122106, 117294],
  "uti-mutual-fund": [64690, 64064, 62014, 59740, 66228, 71843, 70417, 72033, 72484, 67556],
  "canara-robeco-mutual-fund": [33807, 34245, 35769, 35233, 39467, 41806, 42623, 45021, 46367, 45703],
  "motilal-oswal-mutual-fund": [17391, 17294, 16711, 15840, 17228, 18018, 18036, 18568, 18552, 17349],
};

function fyAverage(points: { date: string; value: number }[]): { avg: number | null; days: number; first: string | null; last: string | null } {
  const rows = points.filter((p) => p.date >= MIN_DATE && p.date <= MAX_DATE && !LEDGER_SPECIAL_SESSIONS.has(p.date));
  if (rows.length === 0) return { avg: null, days: 0, first: null, last: null };
  return { avg: rows.reduce((s, p) => s + p.value, 0) / rows.length, days: rows.length, first: rows[0].date, last: rows[rows.length - 1].date };
}

const fmt = (v: number | null) => (v == null ? "—" : Math.round(v).toLocaleString("en-IN"));

async function main() {
  console.log(APPLY ? "MODE: APPLY (writes anchors + daily rows)" : "MODE: DRY RUN (no writes)");

  // The compounding needs a NIFTY_500 row on every trading day from the
  // Mar-2022 anchor on.
  const levels = await db
    .select({ d: indexDailyLevel.snapshotDate })
    .from(indexDailyLevel)
    .where(and(eq(indexDailyLevel.indexKey, "NIFTY_500"), gte(indexDailyLevel.snapshotDate, "2022-03-01"), lte(indexDailyLevel.snapshotDate, MAX_DATE)))
    .orderBy(asc(indexDailyLevel.snapshotDate));
  console.log(`NIFTY_500 rows 2022-03-01..${MAX_DATE}: ${levels.length} (first ${levels[0]?.d ?? "—"})`);
  if (!levels.length || levels[0].d > MIN_DATE) throw new Error(`NIFTY_500 levels start after ${MIN_DATE}.`);

  let marchCloses: { snapshotDate: string; levelValue: number }[] = [];
  if (levels[0].d > "2022-03-31") {
    const closes = await fetchHistoricalCloses(INDEX_SECURITY_IDS.NIFTY_500, "IDX_I", "2022-03-01", "2022-03-31", "INDEX");
    marchCloses = closes.filter((c) => c.date <= "2022-03-31").map((c) => ({ snapshotDate: c.date, levelValue: c.close }));
    if (!marchCloses.length) throw new Error("Couldn't fetch NIFTY_500 closes for March 2022 from DHAN.");
    const last = marchCloses[marchCloses.length - 1];
    console.log(`NIFTY_500 March 2022 from DHAN: ${marchCloses.length} closes, last ${last.snapshotDate}=${last.levelValue}`);
    if (APPLY) {
      await writeIndexDailyLevelRows(marchCloses.map((c) => ({ indexKey: "NIFTY_500", snapshotDate: c.snapshotDate, levelValue: c.levelValue })));
      console.log("  APPLIED: March 2022 NIFTY_500 closes stored in index_daily_level");
    }
  }

  const monthEnd = new Map<string, string>();
  for (const m of MONTHS) {
    monthEnd.set(m, m === "2022-03" && marchCloses.length ? marchCloses[marchCloses.length - 1].snapshotDate : await resolveMonthEndTradingDate(lastDayOfReportMonth(m)));
  }
  console.log("Month-end trading days:", [...monthEnd.entries()].map(([m, d]) => `${m}→${d}`).join(", "));

  const listed = await db
    .select({ amcId: amcListedStock.amcId, slug: amcs.slug, name: amcs.overviewName })
    .from(amcListedStock)
    .innerJoin(amcs, eq(amcListedStock.amcId, amcs.id));

  for (const [slug, values] of Object.entries(ANCHORS)) {
    const amc = listed.find((l) => l.slug === slug);
    if (!amc) {
      console.log(`\n${slug}: no amc_listed_stock row -- skipped.`);
      continue;
    }
    const added: HistoricalAumAnchorInput[] = MONTHS.map((m, i) => ({ reportMonth: m, monthEndDate: monthEnd.get(m)!, exitAumCr: values[i] }));
    const existing = await db.select().from(amcHistoricalAumAnchor).where(eq(amcHistoricalAumAnchor.amcId, amc.amcId));
    const oldFeb = existing.find((a) => a.reportMonth === "2023-02");
    const merged: HistoricalAumAnchorInput[] = [
      ...existing.filter((a) => !MONTHS.includes(a.reportMonth as (typeof MONTHS)[number])),
      ...added,
    ];

    const preview = await computeHistoricalAumEstimates(amc.amcId, {
      ignorePriceFloor: true,
      minDate: MIN_DATE,
      maxDate: MAX_DATE,
      anchorsOverride: merged,
      dryRun: true,
      extraNiftyLevels: marchCloses,
    });

    const history: AumHistoryPoint[] = await getAmcAumHistory(amc.amcId);
    const before = fyAverage(history.map((p) => ({ date: p.date, value: p.liveAumCr })));
    const after = fyAverage(preview.rows.map((r) => ({ date: r.snapshotDate, value: r.estimatedAumCr })));

    // The window's last row must land on the (unchanged) Mar-2023 anchor and
    // join the existing series on 1 Apr 2023 without a step.
    const lastNew = preview.rows[preview.rows.length - 1];
    const nextExisting = history.find((p) => p.date > MAX_DATE);

    console.log(`\n${amc.name} (${slug})`);
    console.log(`  Feb-2023 anchor: ${fmt(oldFeb ? Number(oldFeb.exitAumCr) : null)} → ${fmt(values[values.length - 1])}`);
    console.log(`  FY23 before: ${fmt(before.avg)} over ${before.days} days (${before.first ?? "—"}..${before.last ?? "—"})`);
    console.log(`  FY23 after:  ${fmt(after.avg)} over ${after.days} days (${after.first ?? "—"}..${after.last ?? "—"})`);
    console.log(`  join: ${lastNew?.snapshotDate}=${fmt(lastNew?.estimatedAumCr ?? null)} → ${nextExisting?.date}=${fmt(nextExisting?.liveAumCr ?? null)}`);
    for (const w of preview.warnings) console.log(`  WARNING: ${w}`);

    if (APPLY) {
      for (const a of added) {
        await db
          .insert(amcHistoricalAumAnchor)
          .values({ amcId: amc.amcId, reportMonth: a.reportMonth, monthEndDate: a.monthEndDate, exitAumCr: String(a.exitAumCr) })
          .onConflictDoUpdate({
            target: [amcHistoricalAumAnchor.amcId, amcHistoricalAumAnchor.reportMonth],
            set: { monthEndDate: a.monthEndDate, exitAumCr: String(a.exitAumCr) },
          });
      }
      const written = await computeHistoricalAumEstimates(amc.amcId, { ignorePriceFloor: true, minDate: MIN_DATE, maxDate: MAX_DATE });
      console.log(`  APPLIED: ${added.length} anchors upserted, ${written.rowsWritten} daily rows written (${written.firstWrittenDate}..${written.lastWrittenDate})`);
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("FY23 AUM backfill failed:", err);
    process.exit(1);
  });
