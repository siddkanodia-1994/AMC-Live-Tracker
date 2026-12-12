import { NextResponse } from "next/server";
import { withErrorHandling } from "@/lib/api/with-error-handling";
import { withOwnerAuth } from "@/lib/api/with-owner-auth";
import { isManualFy, isManualQ4Base, isSlug, MANUAL_FY_MAX, MANUAL_FY_MIN } from "@/lib/aum/manual-fy-row";
import { getManualFyRow, setManualFyValue, setManualFyYear, setManualQ4Base } from "@/lib/aum/manual-fy-store";

// The AUM Summary's manual FY row (shown with "Project Q4" on): GET the
// row; POST { fiscalYear } picks the year shown for every AMC, POST
// { fiscalYear, slug, value } sets one AMC's AUM for that year (null
// clears it), POST { q4Base: "fy" | "q4" } picks what the Q4 row's YoY is
// measured against (FY (proj.) or Q4 (proj.)), for every AMC; add part: "q4" for that year's Q4 (Q4 FY 2028) instead. Saving is owner-only; visitors' edits stay in their browser.
export const GET = withErrorHandling(async () => {
  return NextResponse.json(await getManualFyRow());
});

export const POST = withOwnerAuth(withErrorHandling(async (request: Request) => {
  const body = await request.json().catch(() => null);
  if (body?.q4Base !== undefined) {
    if (!isManualQ4Base(body.q4Base)) return NextResponse.json({ error: 'q4Base must be "fy" or "q4"' }, { status: 400 });
    return NextResponse.json(await setManualQ4Base(body.q4Base));
  }
  const fiscalYear = body?.fiscalYear;
  if (!isManualFy(fiscalYear)) {
    return NextResponse.json({ error: `fiscalYear must be a whole year from ${MANUAL_FY_MIN} to ${MANUAL_FY_MAX}` }, { status: 400 });
  }
  if (body?.slug === undefined) return NextResponse.json(await setManualFyYear(fiscalYear));
  if (!isSlug(body.slug)) return NextResponse.json({ error: "slug is invalid" }, { status: 400 });
  const value = body.value;
  if (value !== null && !(typeof value === "number" && Number.isFinite(value) && value >= 0)) {
    return NextResponse.json({ error: "value must be a non-negative number or null" }, { status: 400 });
  }
  const part = body.part ?? "fy";
  if (part !== "fy" && part !== "q4") return NextResponse.json({ error: 'part must be "fy" or "q4"' }, { status: 400 });
  return NextResponse.json(await setManualFyValue(fiscalYear, body.slug, value, part));
}));
