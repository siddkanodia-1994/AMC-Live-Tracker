import { NextResponse } from "next/server";
import { withAdminAuth } from "@/lib/api/with-admin-auth";
import { db } from "@/lib/db/client";
import { weeklyReport } from "@/lib/db/schema";
import { checkedProblem, figuresKey } from "@/lib/reports/weekly/check";
import { buildWeeklyReportData } from "@/lib/reports/weekly/compute";
import { renderWeeklyReportHtml } from "@/lib/reports/weekly/render";
import { loadWeeklyReportInputs } from "@/lib/reports/weekly/server-inputs";
import type { WeeklyCommentary, WeeklyReportData } from "@/lib/reports/weekly/types";
import { parseWeeklyReportUpload } from "@/lib/reports/weekly/upload";

export const maxDuration = 60;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// /admin's "Publish a checked report": the same gate as `agent-cli report
// publish`, run on the server. The browser sends the week's figures.json,
// commentary.json and (optionally) its PDF; the uploaded figures must match a
// fresh computation from production, the commentary's pass stamp must still
// match them, and the HTML is rendered here from those, never taken from the
// upload. Then the week's row is replaced, exactly as the CLI's POST does.
export const POST = withAdminAuth(async (request: Request) => {
  const body: unknown = await request.json().catch(() => null);
  if (!isObject(body) || !isObject(body.figures) || !isObject(body.commentary)) {
    return NextResponse.json({ error: "figures.json and commentary.json are both needed" }, { status: 400 });
  }
  const saved = body.figures as unknown as WeeklyReportData;
  const commentary = body.commentary as unknown as WeeklyCommentary;
  if (saved.version !== 1 || typeof saved.asOf !== "string" || typeof saved.weekEnding !== "string" || !Array.isArray(saved.amcs)) {
    return NextResponse.json({ error: "figures.json isn't a weekly report's figures" }, { status: 400 });
  }

  const problem = checkedProblem(saved, commentary);
  if (problem) return NextResponse.json({ error: `not publishing: ${problem}` }, { status: 409 });

  const fresh = buildWeeklyReportData(await loadWeeklyReportInputs(saved.asOf), saved.asOf, new Date().toISOString());
  if (figuresKey(fresh) !== figuresKey(saved)) {
    return NextResponse.json({ error: "figures.json no longer matches production (a setting or input changed since it was generated); re-run the report" }, { status: 409 });
  }

  const parsed = parseWeeklyReportUpload({
    weekEnding: saved.weekEnding,
    asOfDate: saved.asOf,
    html: renderWeeklyReportHtml(saved, commentary),
    pdfBase64: typeof body.pdfBase64 === "string" ? body.pdfBase64 : null,
    figures: saved,
    commentary,
  });
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const v = parsed.value;
  const [row] = await db
    .insert(weeklyReport)
    .values(v)
    .onConflictDoUpdate({
      target: weeklyReport.weekEnding,
      set: { asOfDate: v.asOfDate, html: v.html, pdfBase64: v.pdfBase64, figures: v.figures, commentary: v.commentary, updatedAt: new Date() },
    })
    .returning({ id: weeklyReport.id, weekEnding: weeklyReport.weekEnding });
  return NextResponse.json(row);
});
