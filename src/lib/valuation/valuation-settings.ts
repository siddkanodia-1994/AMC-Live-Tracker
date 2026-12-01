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

/** The Best fit AUM move, in % (0 ≤ x < 100). */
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
 * Where Bear / Base / Bull sit, in standard deviations, for every SD-based
 * Target Price method (Ratio, Best fit's Share price ÷ Model, and the PE /
 * Mcap-Sales bands where no multiple is typed): Base at `base` SD from the
 * mean, Bear and Bull `spread` SD either side. One setting for all methods
 * (the user's choice, 2026-11-30); Mean ±1 SD reproduces the old levels.
 */
export interface ValuationSdLevels {
  base: number;
  spread: number;
}

export const DEFAULT_VALUATION_SD_LEVELS: ValuationSdLevels = { base: 0, spread: 1 };
export const SD_BASE_OPTIONS = [1, 0.5, 0, -0.5, -1, -1.5] as const;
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
 * Where Best fit's Bear / Bull come from: the line read at its AUM −/+ x%
 * (as it always was; the SD setting doesn't touch it), or Share price ÷
 * Model bands at the SD setting × today's model value (the Regression sub
 * tab's Model Ratio Analysis maths; since 2026-12-01 on the Target Price's
 * shared Period and history AUM average). Older saved rows lack it (AUM −/+ %).
 */
export type BestFitBasis = "aumPct" | "modelSd";
export const DEFAULT_BEST_FIT_BASIS: BestFitBasis = "aumPct";

export function isBestFitBasis(value: unknown): value is BestFitBasis {
  return value === "aumPct" || value === "modelSd";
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

/** An AMC's SD levels: its own if set, else the shared default. */
export function sdLevelsForAmc(defaultLevels: ValuationSdLevels, byAmc: ValuationSdLevelsByAmc | undefined, slug: string): ValuationSdLevels {
  return byAmc?.[slug] ?? defaultLevels;
}
