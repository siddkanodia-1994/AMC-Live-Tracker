import { NextResponse } from "next/server";
import { applyGoldSilverBlendToLiveSnapshot, computeLiveAum, NoDataImportedError } from "@/lib/aum/compute-live-aum";
import { computeOverviewAsOf } from "@/lib/aum/overview-as-of";
import { getCanonicalSnapshotDateBounds } from "@/lib/aum/history";
import { getDailyDataQualityAlerts } from "@/lib/aum/daily-data-quality";
import { getRecentOutageReclaims } from "@/lib/aum/outage-reclaim-log";
import { getRecentStaleMappingCorrections, getUnresolvedStaleMappings } from "@/lib/aum/stale-mapping-reclaim";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const forceRefresh = url.searchParams.get("refresh") === "1";
  const asOfDateRaw = url.searchParams.get("asOfDate");
  const asOfDate = asOfDateRaw && /^\d{4}-\d{2}-\d{2}$/.test(asOfDateRaw) ? asOfDateRaw : undefined;
  const blendGoldSilverAmcIdsRaw = url.searchParams.get("blendGoldSilverAmcIds");
  const blendGoldSilverAmcIds = blendGoldSilverAmcIdsRaw
    ? blendGoldSilverAmcIdsRaw.split(",").map(Number).filter((n) => Number.isFinite(n))
    : [];

  try {
    if (asOfDate) {
      // Same Gold/Silver blend as live mode, read for the chosen date (and
      // its previous snapshot day) from the same ETF daily series, so a past
      // date with the toggle on includes Gold/Silver like every other view.
      const asOfSnapshot = await computeOverviewAsOf(asOfDate);
      const snapshot =
        blendGoldSilverAmcIds.length > 0
          ? { ...asOfSnapshot, ...(await applyGoldSilverBlendToLiveSnapshot(asOfSnapshot, blendGoldSilverAmcIds)) }
          : asOfSnapshot;
      return NextResponse.json(snapshot);
    }
    // computeLiveAum now fetches Nifty 50/500 as part of its own single
    // DHAN LTP batch (see compute-live-aum.ts) -- no second, independent
    // DHAN call to coordinate here anymore, safe to run everything
    // concurrently.
    const [liveSnapshot, bounds, dailyDataQualityAlert, outageReclaims, staleMappingCorrections, unresolvedStaleMappings] = await Promise.all([
      computeLiveAum({ forceRefresh }),
      getCanonicalSnapshotDateBounds(),
      getDailyDataQualityAlerts().catch(() => null),
      getRecentOutageReclaims().catch(() => []),
      getRecentStaleMappingCorrections().catch(() => []),
      getUnresolvedStaleMappings().catch(() => []),
    ]);
    const snapshot =
      blendGoldSilverAmcIds.length > 0
        ? await applyGoldSilverBlendToLiveSnapshot(liveSnapshot, blendGoldSilverAmcIds)
        : liveSnapshot;
    return NextResponse.json({
      ...snapshot,
      asOfDate: null,
      minSnapshotDate: bounds.minDate,
      maxSnapshotDate: bounds.maxDate,
      dailyDataQualityAlert,
      outageReclaims,
      staleMappingCorrections,
      unresolvedStaleMappings,
    });
  } catch (err) {
    if (err instanceof NoDataImportedError) {
      return NextResponse.json({ error: err.message, code: "NO_DATA" }, { status: 404 });
    }
    console.error(err);
    return NextResponse.json({ error: "Failed to compute live AUM" }, { status: 500 });
  }
}
