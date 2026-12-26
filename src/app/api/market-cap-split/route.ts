import { NextResponse } from "next/server";
import { NoDataImportedError } from "@/lib/aum/compute-live-aum";
import { getMarketCapSplit } from "@/lib/aum/market-cap-split-data";

// ?period=YYYY-MM for a past month-end, omitted for live.
// ?blendGoldSilverAmcIds=1,2 as in /api/live-aum.
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const blendGoldSilverAmcIds = (params.get("blendGoldSilverAmcIds") ?? "")
    .split(",")
    .filter((s) => s !== "")
    .map(Number)
    .filter((n) => Number.isInteger(n));

  try {
    return NextResponse.json(
      await getMarketCapSplit({ period: params.get("period") ?? undefined, blendGoldSilverAmcIds })
    );
  } catch (err) {
    if (err instanceof NoDataImportedError) {
      return NextResponse.json({ error: err.message, code: "NO_DATA" }, { status: 404 });
    }
    console.error(err);
    return NextResponse.json({ error: "Failed to compute the market-cap split" }, { status: 500 });
  }
}
