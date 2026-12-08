// The Valuation Model's saved choices (stored with the Stock
// Correlation defaults). No imports on purpose: correlation-defaults.ts and
// target-price.ts both use these, and target-price.ts reaches
// correlation-defaults.ts through fortnightly-update.ts -- a shared leaf
// module keeps that from becoming an import cycle.

/** The "Custom" choice: an AUM typed in for each AMC instead of an N-day average. */
export const CUSTOM_AUM_DAYS = -1;

/** AUM averaging choices for the Ratio and Best fit inputs (0 = live, today's value). */
export const VALUATION_AUM_DAYS_OPTIONS = [
  { value: 0, label: "Live" },
  { value: 5, label: "5D avg" },
  { value: 10, label: "10D avg" },
  { value: 15, label: "15D avg" },
  { value: 20, label: "20D avg" },
  { value: 45, label: "45D avg" },
  { value: CUSTOM_AUM_DAYS, label: "Custom" },
] as const;

export const DEFAULT_VALUATION_RATIO_DAYS = 45;
export const DEFAULT_BEST_FIT_AUM_DAYS = 45;
export const DEFAULT_BEST_FIT_AUM_PCT = 10;

export function isValuationAumDays(value: unknown): value is number {
  return typeof value === "number" && VALUATION_AUM_DAYS_OPTIONS.some((o) => o.value === value);
}

/** The old Best fit AUM move, in % (0 ≤ x < 100). Still read and stored so older saves and clients keep working; nothing uses it since Best fit model (2026-12-03). */
export function isBestFitAumPct(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value < 100;
}

/** The Ratio's "Today's AUM" choices: the AUM multiplied into the mean ratio (and ±1 SD). */
export const RATIO_TODAY_AUM_OPTIONS = [
  { value: 0, label: "Live" },
  { value: 5, label: "5D avg" },
  { value: 10, label: "10D avg" },
  { value: 20, label: "20D avg" },
  { value: 45, label: "45D avg" },
  { value: CUSTOM_AUM_DAYS, label: "Custom" },
] as const;

/** The two typed day boxes (Ratio history AUM avg, Best fit line moving avg). */
export const MIN_VALUATION_AVG_DAYS = 1;
export const MAX_VALUATION_AVG_DAYS = 250;

export function isValuationAvgDays(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= MIN_VALUATION_AVG_DAYS && value <= MAX_VALUATION_AVG_DAYS;
}

/** The Target Price Average's weight (%) per method. */
export interface ValuationWeights {
  ratio: number;
  bestFit: number;
  pe: number;
  mcapSales: number;
}

export const DEFAULT_VALUATION_WEIGHTS: ValuationWeights = { ratio: 35, bestFit: 10, pe: 50, mcapSales: 5 };

/** The weight dropdown's choices: 0–100% in 5% steps. */
export const VALUATION_WEIGHT_OPTIONS = Array.from({ length: 21 }, (_, i) => i * 5);

export function isValuationWeights(value: unknown): value is ValuationWeights {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const w = value as Record<string, unknown>;
  return (["ratio", "bestFit", "pe", "mcapSales"] as const).every(
    (k) => typeof w[k] === "number" && Number.isInteger(w[k]) && (w[k] as number) >= 0 && (w[k] as number) <= 100
  );
}

/**
 * Where Bear / Base / Bull sit, in standard deviations, for every Target
 * Price method (Ratio, Best fit on either basis, and the PE / Mcap-Sales
 * bands where no multiple is typed): Base at `base` SD from the
 * mean, Bear and Bull `spread` SD either side. One setting for all methods
 * (the user's choice, 2026-11-30); Mean ±1 SD reproduces the old levels.
 */
export interface ValuationSdLevels {
  base: number;
  spread: number;
}

export const DEFAULT_VALUATION_SD_LEVELS: ValuationSdLevels = { base: 0, spread: 1 };
export const SD_BASE_OPTIONS = [2, 1.5, 1, 0.5, 0, -0.5, -1, -1.5, -2] as const;
export const SD_SPREAD_OPTIONS = [0.5, 1, 1.5, 2] as const;

export function isValuationSdLevels(value: unknown): value is ValuationSdLevels {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (SD_BASE_OPTIONS as readonly number[]).includes(v.base as number) && (SD_SPREAD_OPTIONS as readonly number[]).includes(v.spread as number);
}

/** The SD offset of each scenario: Bear = base − spread, Base = base, Bull = base + spread. */
export function sdLevelOffsets(levels: ValuationSdLevels): { bear: number; base: number; bull: number } {
  return { bear: levels.base - levels.spread, base: levels.base, bull: levels.base + levels.spread };
}

/** "Mean", "−0.5 SD", "+1 SD". */
export function sdLevelText(k: number): string {
  if (k === 0) return "Mean";
  return `${k > 0 ? "+" : "−"}${Math.abs(k)} SD`;
}

/** "−1 SD / Mean / +1 SD" for a setting. */
export function sdLevelsText(levels: ValuationSdLevels): string {
  const o = sdLevelOffsets(levels);
  return [o.bear, o.base, o.bull].map(sdLevelText).join(" / ");
}

/**
 * Where Best fit's Bear / Base / Bull come from, both at the SD setting
 * (2026-12-03). "bestFitModel": Base is the line read at Today's AUM (the
 * regression target) × (1 + Base level × SD %), and Bear / Bull are Base ×
 * (1 ∓ spread × SD %) (2026-12-08), SD % being the 1 SD of Share price ÷ Best
 * fit over the fit window (or a typed % per AMC). "modelSd": Share price ÷
 * Model bands × today's model value (the Regression sub tab's Model Ratio
 * Analysis maths, centred on the ratio's own mean). Both fit on the Target
 * Price's shared Period and history AUM average.
 *
 * "aumPct" is the old name of "bestFitModel" (it read the line at AUM −/+ x%
 * and ignored the SD setting); a saved or posted "aumPct" is read as
 * "bestFitModel" so nothing that still sends it breaks.
 */
export type BestFitBasis = "bestFitModel" | "modelSd";
export const DEFAULT_BEST_FIT_BASIS: BestFitBasis = "bestFitModel";
const LEGACY_BEST_FIT_BASIS = "aumPct";

export function isBestFitBasis(value: unknown): value is BestFitBasis {
  return value === "bestFitModel" || value === "modelSd";
}

/** A saved or posted basis, with the legacy "aumPct" read as "bestFitModel"; null when it's neither. */
export function parseBestFitBasis(value: unknown): BestFitBasis | null {
  if (value === LEGACY_BEST_FIT_BASIS) return "bestFitModel";
  return isBestFitBasis(value) ? value : null;
}

/** A typed Best fit SD %, the 1 SD move in % (0 < x < 100). */
export function isBestFitSdPct(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value < 100;
}

/** The typed Best fit SD % per AMC (slug → %); AMCs without one use the auto SD. Unknown slugs and bad values are dropped. */
export type BestFitSdPctByAmc = Record<string, number>;

export function sanitizeBestFitSdPctByAmc(value: unknown, slugs: ReadonlySet<string>): BestFitSdPctByAmc | null {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const out: BestFitSdPctByAmc = {};
  for (const [slug, pct] of Object.entries(value as Record<string, unknown>)) {
    if (slugs.has(slug) && isBestFitSdPct(pct)) out[slug] = pct;
  }
  return out;
}

/**
 * Each AMC's own SD levels (slug → levels), set when an AMC should differ
 * from the shared default; an AMC without an entry follows the default
 * (the user's choice, 2026-11-30). Unknown slugs and bad levels are dropped.
 */
export type ValuationSdLevelsByAmc = Record<string, ValuationSdLevels>;

export function sanitizeSdLevelsByAmc(value: unknown, slugs: ReadonlySet<string>): ValuationSdLevelsByAmc | null {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const out: ValuationSdLevelsByAmc = {};
  for (const [slug, levels] of Object.entries(value as Record<string, unknown>)) {
    if (slugs.has(slug) && isValuationSdLevels(levels)) out[slug] = { base: levels.base, spread: levels.spread };
  }
  return out;
}

/**
 * Each AMC's own Target Price weights (slug → weights), set when an AMC
 * should weigh the methods differently from the shared default; an AMC
 * without an entry follows the default (the user's choice, 2026-12-05).
 * Unknown slugs and bad weights are dropped.
 */
export type ValuationWeightsByAmc = Record<string, ValuationWeights>;

export function sanitizeWeightsByAmc(value: unknown, slugs: ReadonlySet<string>): ValuationWeightsByAmc | null {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const out: ValuationWeightsByAmc = {};
  for (const [slug, w] of Object.entries(value as Record<string, unknown>)) {
    if (slugs.has(slug) && isValuationWeights(w)) out[slug] = { ratio: w.ratio, bestFit: w.bestFit, pe: w.pe, mcapSales: w.mcapSales };
  }
  return out;
}

/** An AMC's weights: its own if set, else the shared default. */
export function weightsForAmc(defaultWeights: ValuationWeights, byAmc: ValuationWeightsByAmc | undefined, slug: string): ValuationWeights {
  return byAmc?.[slug] ?? defaultWeights;
}

/** "35 / 10 / 50 / 5" (Ratio / Best fit / PE / Mcap-Sales). */
export function weightsText(w: ValuationWeights): string {
  return `${w.ratio} / ${w.bestFit} / ${w.pe} / ${w.mcapSales}`;
}

/** An AMC's SD levels: its own if set, else the shared default. */
export function sdLevelsForAmc(defaultLevels: ValuationSdLevels, byAmc: ValuationSdLevelsByAmc | undefined, slug: string): ValuationSdLevels {
  return byAmc?.[slug] ?? defaultLevels;
}
