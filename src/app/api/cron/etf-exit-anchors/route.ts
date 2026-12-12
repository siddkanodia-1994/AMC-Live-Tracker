import { NextResponse } from "next/server";
import { anchorTotalsByMonthEnd, FIRST_AMFI_ANCHOR_MONTH, runEtfAmfiExitAnchorLoad } from "@/lib/etf/amfi-exit-anchors";
import { flushOpsRun, runOpsStep, startOpsRun } from "@/lib/ops/run-log";
import { getIstDateString } from "@/lib/utils/date";

// The first run after deploy reloads every month-end since Oct-2025 (about
// 25 AMFI calls plus one NAV fetch and a rebuild for ~45 schemes); every
// later run re-reads only the last two month-ends and is a few seconds.
export const maxDuration = 300;

// Daily: loads each new Gold/Silver ETF month-end from AMFI as soon as AMFI
// publishes it, and re-reads the previous two so AMFI's later revisions
// land too. Same CRON_SECRET bearer check as /api/cron/daily-snapshot,
// failing closed when the secret is missing.
export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET;
  if (!expected) return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${expected}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const run = startOpsRun("cron", "etf-exit-anchors");
  const before = await anchorTotalsByMonthEnd(FIRST_AMFI_ANCHOR_MONTH).catch(() => []);
  const result = await runOpsStep(
    run,
    "runEtfAmfiExitAnchorLoad",
    () => runEtfAmfiExitAnchorLoad({ todayIst: getIstDateString() }),
    (r) => ({
      summary: `${r.months.length} month(s) read, ${r.changes.length} anchor(s) changed, ${r.schemesRebuilt} scheme(s) rebuilt`,
      details: { months: r.months, changes: r.changes.slice(0, 100), rowsRebuilt: r.rowsRebuilt },
    })
  );
  await flushOpsRun(run);
  const after = await anchorTotalsByMonthEnd(FIRST_AMFI_ANCHOR_MONTH).catch(() => []);
  return NextResponse.json({ ok: result !== undefined, result, before, after });
}
