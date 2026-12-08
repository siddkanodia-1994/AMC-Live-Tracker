import { NextResponse } from "next/server";
import { withErrorHandling } from "@/lib/api/with-error-handling";
import { withOwnerAuth } from "@/lib/api/with-owner-auth";
import { deleteSipPctQuarter, getSipPctLastQuarter, getSipQuarterlyMatrix, setSipEqAumPct, setSipPctLastQuarter } from "@/lib/aum/sip-quarterly";
import { MATRIX_FIRST_QUARTER } from "@/lib/aum/sip-quarterly-matrix";

// Every listed AMC's quarterly SIP history (AMC Analytics › SIP & Score's
// cross-AMC tables), plus the SIP / Eq AUM % table's saved newest column.
export const GET = withErrorHandling(async () => {
  const [amcs, pctLastQuarter] = await Promise.all([getSipQuarterlyMatrix(), getSipPctLastQuarter()]);
  return NextResponse.json({ amcs, pctLastQuarter });
});

function readQuarter(body: Record<string, unknown> | null): { fy: number; q: number } | null {
  const fy = body?.fy;
  const q = body?.q;
  if (typeof fy !== "number" || !Number.isInteger(fy) || fy < 2000 || fy > 2100) return null;
  if (typeof q !== "number" || !Number.isInteger(q) || q < 1 || q > 4) return null;
  if (fy * 4 + q < MATRIX_FIRST_QUARTER.fy * 4 + MATRIX_FIRST_QUARTER.q) return null;
  return { fy, q };
}

// The SIP / Eq AUM % heat map's edits. Owner-only, like the other AMC
// Analytics inputs; visitors' cell edits stay in their own browser.
//   { action: "set", amcId, fy, q, value }  value: fraction (0.094) or null
//   { action: "add-quarter", fy, q }        the new newest column
//   { action: "delete-quarter", fy, q }     the newest column; clears its % for every AMC
export const POST = withOwnerAuth(withErrorHandling(async (request: Request) => {
  const body = await request.json().catch(() => null);
  const quarter = readQuarter(body);
  if (!quarter) return NextResponse.json({ error: "fy and q (1-4) must name a quarter from Q1FY25" }, { status: 400 });
  const action = body?.action;
  if (action === "set") {
    const amcId = typeof body?.amcId === "number" && Number.isInteger(body.amcId) ? body.amcId : null;
    if (amcId === null) return NextResponse.json({ error: "amcId is required" }, { status: 400 });
    const value = body?.value;
    if (value !== null && !(typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1)) {
      return NextResponse.json({ error: "value must be a fraction from 0 to 1, or null" }, { status: 400 });
    }
    await setSipEqAumPct(amcId, quarter, value);
  } else if (action === "add-quarter") {
    await setSipPctLastQuarter(quarter);
  } else if (action === "delete-quarter") {
    await deleteSipPctQuarter(quarter);
  } else {
    return NextResponse.json({ error: 'action must be "set", "add-quarter" or "delete-quarter"' }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}));
