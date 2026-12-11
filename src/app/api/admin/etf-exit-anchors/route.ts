import { NextResponse } from "next/server";
import { withAdminAuth } from "@/lib/api/with-admin-auth";
import { anchorTotalsByMonthEnd, FIRST_AMFI_ANCHOR_MONTH, monthRange, runEtfAmfiExitAnchorLoad } from "@/lib/etf/amfi-exit-anchors";
import { getIstDateString } from "@/lib/utils/date";

export const maxDuration = 300;

// Manual trigger for the same AMFI month-end anchor load the daily cron runs.
// POST ?from=YYYY-MM&to=YYYY-MM reloads exactly those months (re-pulling
// even months already loaded); with no params it does what the cron would.
// Returns before/after Gold and Silver month-end totals.
export const POST = withAdminAuth(async (request: Request) => {
  const url = new URL(request.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const valid = (s: string | null) => s === null || /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
  if (!valid(from) || !valid(to) || (to !== null && from === null)) {
    return NextResponse.json({ error: "from/to must be YYYY-MM (to needs from)" }, { status: 400 });
  }
  const today = getIstDateString();
  const lastCompleted = (() => {
    const [y, m] = today.split("-").map(Number);
    return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  })();
  const months = from ? monthRange(from, to ?? lastCompleted) : undefined;

  const before = await anchorTotalsByMonthEnd(from ?? FIRST_AMFI_ANCHOR_MONTH);
  const result = await runEtfAmfiExitAnchorLoad({ todayIst: today, months });
  const after = await anchorTotalsByMonthEnd(from ?? FIRST_AMFI_ANCHOR_MONTH);
  return NextResponse.json({ result, before, after });
});
