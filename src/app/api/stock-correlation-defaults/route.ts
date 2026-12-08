import { NextResponse } from "next/server";
import { withOwnerAuth } from "@/lib/api/with-owner-auth";
import { getStockCorrelationDefaults, LISTED_AMC_SLUGS, sanitizeAumInputs, setStockCorrelationDefaults } from "@/lib/amc-stock/correlation-defaults";
import {
  DEFAULT_WHAT_IF_AUM_DAYS,
  isWhatIfAumDays,
  MAX_AUM_INPUT_CR,
  WHAT_IF_AUM_DAYS_OPTIONS,
} from "@/lib/amc-stock/aum-what-if";
import { isRangeOption, RANGE_OPTIONS } from "@/lib/aum/date-range";
import { RATIO_BASIS_OPTIONS } from "@/lib/aum/series-math";
import { EXTRA_LAG_OPTIONS } from "@/lib/amc-stock/regression-engine";
import { resolveFitSettings } from "@/lib/amc-stock/fit-settings";
import {
  isBestFitAumPct,
  isValuationAumDays,
  isValuationAvgDays,
  isValuationSdLevels,
  isValuationWeights,
  MAX_VALUATION_AVG_DAYS,
  parseBestFitBasis,
  sanitizeBestFitSdPctByAmc,
  sanitizeSdLevelsByAmc,
  sanitizeWeightsByAmc,
  MIN_VALUATION_AVG_DAYS,
  VALUATION_AUM_DAYS_OPTIONS,
} from "@/lib/valuation/valuation-settings";

// Reads are open. Saving is owner-only (session cookie or admin secret):
// these defaults drive AMC Analytics' Ratio / Regression / Target Price for
// everyone and the weekly report, so a visitor's Save as default no longer
// overwrites the owner's (2026-12-08; was open to any visitor before).
export async function GET() {
  const defaults = await getStockCorrelationDefaults();
  return NextResponse.json(defaults);
}

export const POST = withOwnerAuth(async (request: Request) => {
  const body = await request.json().catch(() => null);

  const range = body?.range;
  if (!isRangeOption(range)) {
    return NextResponse.json({ error: `range must be one of ${RANGE_OPTIONS.map((o) => o.value).join(", ")}, or from:YYYY-MM-DD` }, { status: 400 });
  }
  const maDays = Number(body?.maDays);
  if (!Number.isFinite(maDays) || maDays < 0) {
    return NextResponse.json({ error: "maDays must be a non-negative number" }, { status: 400 });
  }
  const ratioBasis = body?.ratioBasis;
  if (!RATIO_BASIS_OPTIONS.some((o) => o.value === ratioBasis)) {
    return NextResponse.json(
      { error: `ratioBasis must be one of ${RATIO_BASIS_OPTIONS.map((o) => o.value).join(", ")}` },
      { status: 400 }
    );
  }
  const aumOnlyAveraging = body?.aumOnlyAveraging;
  if (typeof aumOnlyAveraging !== "boolean") {
    return NextResponse.json({ error: "aumOnlyAveraging must be a boolean" }, { status: 400 });
  }
  const levelsCorrelation = body?.levelsCorrelation;
  if (typeof levelsCorrelation !== "boolean") {
    return NextResponse.json({ error: "levelsCorrelation must be a boolean" }, { status: 400 });
  }
  const extraLagDays = Number(body?.extraLagDays);
  if (!EXTRA_LAG_OPTIONS.some((o) => o.value === extraLagDays)) {
    return NextResponse.json({ error: `extraLagDays must be one of ${EXTRA_LAG_OPTIONS.map((o) => o.value).join(", ")}` }, { status: 400 });
  }

  // Optional (older clients omit it). Every entry must be valid -- a
  // partially-bad map is rejected, not silently trimmed.
  const aumInputs = sanitizeAumInputs(body?.aumInputs);
  const sentCount = body?.aumInputs && typeof body.aumInputs === "object" ? Object.keys(body.aumInputs).length : 0;
  if (aumInputs === null || Object.keys(aumInputs).length !== sentCount) {
    return NextResponse.json(
      { error: `aumInputs must map listed AMC slugs to an AUM in ₹ cr between 0 and ${MAX_AUM_INPUT_CR.toLocaleString("en-IN")}` },
      { status: 400 }
    );
  }

  // Optional too (older clients omit it -> the 5-day default).
  const whatIfAumDays = body?.whatIfAumDays ?? DEFAULT_WHAT_IF_AUM_DAYS;
  if (!isWhatIfAumDays(whatIfAumDays)) {
    return NextResponse.json(
      { error: `whatIfAumDays must be one of ${WHAT_IF_AUM_DAYS_OPTIONS.map((o) => o.value).join(", ")}` },
      { status: 400 }
    );
  }

  // The Valuation Model's choices are optional. When a save omits
  // them (the Stock Correlation table's own "Save as default" never sends
  // them), the stored values are kept rather than reset.
  const stored = await getStockCorrelationDefaults();
  const valuationRatioDays = body?.valuationRatioDays ?? stored.valuationRatioDays;
  const bestFitAumDays = body?.bestFitAumDays ?? stored.bestFitAumDays;
  const bestFitAumPct = body?.bestFitAumPct ?? stored.bestFitAumPct;
  const dayChoices = VALUATION_AUM_DAYS_OPTIONS.map((o) => o.value).join(", ");
  if (!isValuationAumDays(valuationRatioDays)) {
    return NextResponse.json({ error: `valuationRatioDays must be one of ${dayChoices}` }, { status: 400 });
  }
  if (!isValuationAumDays(bestFitAumDays)) {
    return NextResponse.json({ error: `bestFitAumDays must be one of ${dayChoices}` }, { status: 400 });
  }
  if (!isBestFitAumPct(bestFitAumPct)) {
    return NextResponse.json({ error: "bestFitAumPct must be a number from 0 to under 100" }, { status: 400 });
  }
  const valuationRatioRange = body?.valuationRatioRange ?? stored.valuationRatioRange;
  const bestFitRange = body?.bestFitRange ?? stored.bestFitRange;
  const valuationRatioHistoryDays = body?.valuationRatioHistoryDays ?? stored.valuationRatioHistoryDays;
  const bestFitMaDays = body?.bestFitMaDays ?? stored.bestFitMaDays;
  const rangeChoices = `${RANGE_OPTIONS.map((o) => o.value).join(", ")}, or from:YYYY-MM-DD`;
  if (!isRangeOption(valuationRatioRange)) {
    return NextResponse.json({ error: `valuationRatioRange must be one of ${rangeChoices}` }, { status: 400 });
  }
  if (!isRangeOption(bestFitRange)) {
    return NextResponse.json({ error: `bestFitRange must be one of ${rangeChoices}` }, { status: 400 });
  }
  const dayRange = `a whole number of days from ${MIN_VALUATION_AVG_DAYS} to ${MAX_VALUATION_AVG_DAYS}`;
  if (!isValuationAvgDays(valuationRatioHistoryDays)) {
    return NextResponse.json({ error: `valuationRatioHistoryDays must be ${dayRange}` }, { status: 400 });
  }
  if (!isValuationAvgDays(bestFitMaDays)) {
    return NextResponse.json({ error: `bestFitMaDays must be ${dayRange}` }, { status: 400 });
  }
  // Per-AMC typed AUMs for the Custom choice; kept as stored when omitted,
  // and rejected (not trimmed) when any entry is bad, like aumInputs.
  const customMaps: Record<"valuationRatioCustomAum" | "bestFitCustomAum", Record<string, number>> = {
    valuationRatioCustomAum: stored.valuationRatioCustomAum,
    bestFitCustomAum: stored.bestFitCustomAum,
  };
  for (const key of ["valuationRatioCustomAum", "bestFitCustomAum"] as const) {
    if (body?.[key] === undefined) continue;
    const map = sanitizeAumInputs(body[key]);
    if (map === null || Object.keys(map).length !== Object.keys(body[key] ?? {}).length) {
      return NextResponse.json(
        { error: `${key} must map listed AMC slugs to an AUM in ₹ cr between 0 and ${MAX_AUM_INPUT_CR.toLocaleString("en-IN")}` },
        { status: 400 }
      );
    }
    customMaps[key] = map;
  }

  // The Target Price Average's weights; kept as stored when omitted.
  const valuationWeights = body?.valuationWeights ?? stored.valuationWeights;
  if (!isValuationWeights(valuationWeights)) {
    return NextResponse.json({ error: "valuationWeights must give ratio, bestFit, pe and mcapSales each a whole % from 0 to 100" }, { status: 400 });
  }

  // Per-AMC weights; kept as stored when omitted, rejected (not trimmed) when any entry is bad.
  let valuationWeightsByAmc = stored.valuationWeightsByAmc;
  if (body?.valuationWeightsByAmc !== undefined) {
    const map = sanitizeWeightsByAmc(body.valuationWeightsByAmc, LISTED_AMC_SLUGS);
    if (map === null || Object.keys(map).length !== Object.keys(body.valuationWeightsByAmc ?? {}).length) {
      return NextResponse.json({ error: "valuationWeightsByAmc must map listed AMC slugs to ratio, bestFit, pe and mcapSales weights (whole % from 0 to 100)" }, { status: 400 });
    }
    valuationWeightsByAmc = map;
  }
  // Where Bear / Base / Bull sit in SDs; kept as stored when omitted.
  const valuationSdLevels = body?.valuationSdLevels ?? stored.valuationSdLevels;
  // Per-AMC SD levels; kept as stored when omitted, rejected (not trimmed) when any entry is bad.
  let valuationSdLevelsByAmc = stored.valuationSdLevelsByAmc;
  if (body?.valuationSdLevelsByAmc !== undefined) {
    const map = sanitizeSdLevelsByAmc(body.valuationSdLevelsByAmc, LISTED_AMC_SLUGS);
    if (map === null || Object.keys(map).length !== Object.keys(body.valuationSdLevelsByAmc ?? {}).length) {
      return NextResponse.json({ error: "valuationSdLevelsByAmc must map listed AMC slugs to { base, spread } SD levels" }, { status: 400 });
    }
    valuationSdLevelsByAmc = map;
  }
  // "aumPct" (Best fit model's old name, still sent by a tab opened before
  // 2026-12-03) is accepted and stored as "bestFitModel".
  const valuationBestFitBasis = parseBestFitBasis(body?.valuationBestFitBasis ?? stored.valuationBestFitBasis);
  if (valuationBestFitBasis === null) {
    return NextResponse.json({ error: 'valuationBestFitBasis must be "bestFitModel" or "modelSd"' }, { status: 400 });
  }
  // Best fit model's typed SD % per AMC; kept as stored when omitted, rejected (not trimmed) when any entry is bad.
  let valuationBestFitSdPctByAmc = stored.valuationBestFitSdPctByAmc;
  if (body?.valuationBestFitSdPctByAmc !== undefined) {
    const map = sanitizeBestFitSdPctByAmc(body.valuationBestFitSdPctByAmc, LISTED_AMC_SLUGS);
    if (map === null || Object.keys(map).length !== Object.keys(body.valuationBestFitSdPctByAmc ?? {}).length) {
      return NextResponse.json({ error: "valuationBestFitSdPctByAmc must map listed AMC slugs to an SD % above 0 and under 100" }, { status: 400 });
    }
    valuationBestFitSdPctByAmc = map;
  }
  if (!isValuationSdLevels(valuationSdLevels)) {
    return NextResponse.json({ error: "valuationSdLevels must be { base: 2, 1.5, 1, 0.5, 0, -0.5, -1, -1.5 or -2; spread: 0.5, 1, 1.5 or 2 }" }, { status: 400 });
  }

  // AMC Analytics' Ratio / Regression view; kept as stored when omitted.
  const fit = resolveFitSettings(body, stored, new Date().toISOString());
  if (!fit.ok) return NextResponse.json({ error: fit.error }, { status: 400 });

  const defaults = {
    range,
    maDays,
    ratioBasis,
    aumOnlyAveraging,
    levelsCorrelation,
    extraLagDays,
    aumInputs,
    whatIfAumDays,
    valuationRatioDays,
    bestFitAumDays,
    bestFitAumPct,
    valuationRatioRange,
    valuationRatioHistoryDays,
    bestFitRange,
    bestFitMaDays,
    ...customMaps,
    valuationWeights,
    valuationSdLevels,
    valuationWeightsByAmc,
    valuationSdLevelsByAmc,
    valuationBestFitBasis,
    valuationBestFitSdPctByAmc,
    ...fit.value,
  };
  await setStockCorrelationDefaults(defaults);
  return NextResponse.json(defaults);
});
