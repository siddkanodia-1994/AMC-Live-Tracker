import { NextResponse } from "next/server";
import { getIndustryAmfiInputs } from "@/lib/aum/industry-amfi-store";
import type { IndustryAmfiAumResponse } from "@/lib/aum/industry-amfi-series";

// The AUM Summary Industry tab: the model's inputs (AMFI month-end anchors,
// NIFTY 500 levels incl. today's live one, the owner's debt growth rate).
// The browser builds the daily series, so a debt-rate change shows at once.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { anchors, closes, debtRate } = await getIndustryAmfiInputs();
    const body: IndustryAmfiAumResponse = { anchors, closes, debtRate };
    return NextResponse.json(body);
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to load industry AUM" }, { status: 500 });
  }
}
