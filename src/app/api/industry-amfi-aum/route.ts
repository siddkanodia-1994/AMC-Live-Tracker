import { NextResponse } from "next/server";
import { buildIndustryAmfiDaily } from "@/lib/aum/industry-amfi-store";
import type { IndustryAmfiAumPoint, IndustryAmfiAumResponse } from "@/lib/aum/industry-amfi-aum";

// The AUM Summary Industry tab's daily industry AUM (₹ Cr): AMFI month-end
// anchors + NIFTY 500, built on read so today's live NIFTY 500 level (the
// live poll rewrites today's index_daily_level row) shows intraday.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const b = await buildIndustryAmfiDaily();
    const points: IndustryAmfiAumPoint[] = b.rows.map((r) => ({
      date: r.d,
      equityCr: Math.round(r.equity * 100) / 100,
      totalCr: Math.round(r.total * 100) / 100,
      provisional: r.is_provisional,
    }));
    const body: IndustryAmfiAumResponse = {
      points,
      lastAmfiMonth: b.anchors.at(-1)?.reportMonth ?? null,
      provisionalFrom: points.find((p) => p.provisional)?.date ?? null,
    };
    return NextResponse.json(body);
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to load industry AUM" }, { status: 500 });
  }
}
