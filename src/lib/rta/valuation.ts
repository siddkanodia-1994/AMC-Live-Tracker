// Valuation Model inputs, saved for everyone in Supabase (app_settings "valuation.<COMPANY>").
// Shared by the browser (initial state, Save) and the server (validation before storing).
import { RANGES, type Range } from "./stats";
import { DEFAULT_BUILD, parseBuild, type BuildIn } from "./kfinBuild";

/** Bear / Base / Bull; null = not typed (Bear/Bull follow Base, Base uses the default). */
export type Trio = [number | null, number | null, number | null];

export const TARGET_YEARS = [28, 29, 30] as const;
export type TargetYear = (typeof TARGET_YEARS)[number];

export interface ValInputs {
  year: TargetYear; // fiscal year the PAT / revenue estimates and target are for
  pat: Trio; // FY28E PAT, Rs Cr
  rev: Trio; // FY28E revenue, Rs Cr
  pat29: Trio; // FY29E PAT
  rev29: Trio;
  pat30: Trio; // FY30E PAT
  rev30: Trio;
  shares: number | null; // crore shares
  pe: Trio; // target PE (null = band default)
  ps: Trio; // target Mcap / Sales (null = band default)
  corePe: Trio; // KFintech India P/E on the SOTP build's India PAT (null = workbook low / mid / high)
  build: BuildIn; // KFintech SOTP build inputs (India AUM / yield / opex, International)
  d27: number; // discount % FY27 (FY28 target -> FY27)
  dYr: number; // discount rate % a year (FY29 / FY30 target -> FY27, compounded)
  d26: number; // discount % FY26
}
export interface ValWeights {
  ratio: number;
  fit: number;
  pe: number;
  ps: number;
  core: number; // KFintech core P/E (MF RTA + Issuer), from the SOTP workbook
}
export interface ValMethods {
  ratioRange: Range;
  ratioMa: number;
  ratioToday: number;
  fitRange: Range;
  fitMa: number;
  fitToday: number;
}
/** A sell-side broker's estimates (₹ Cr) for FY28 / FY29 / FY30 and target price (₹). */
export interface Broker {
  name: string;
  rev: [number | null, number | null, number | null];
  pat: [number | null, number | null, number | null];
  tp: number | null;
}
export const MAX_BROKERS = 10;
export const blankBroker = (name: string): Broker => ({ name, rev: [null, null, null], pat: [null, null, null], tp: null });
export const DEFAULT_BROKERS: Broker[] = [blankBroker("Motilal Oswal"), blankBroker("360 ONE")];

export interface ValuationConfig {
  sdOwn: SdLevels | null; // this RTA's own SD levels; null = follow the shared default
  inputs: ValInputs;
  brokers: Broker[];
  weights: ValWeights;
  methods: ValMethods;
  bandRange: Range;
}
export interface SavedValuation extends ValuationConfig {
  savedAt: string | null;
}

export const TODAY_DAYS = [0, 5, 10, 20];

// SD levels (same framework as the AMC dashboard): Base = mean + base·SD, Bear / Bull = Base ∓ spread·SD.
// Applied to the Ratio method and the grey PE / Mcap / Sales band multiples. Each RTA can have its own levels
// (sdOwn in its valuation config); otherwise it follows the shared default (app_settings "valuation.sd_default").
export interface SdLevels {
  base: number;
  spread: number;
}
export const SD_BASES = [1, 0.5, 0, -0.5, -1, -1.5];
export const SD_SPREADS = [0.5, 1, 1.5, 2];
export const DEFAULT_SD: SdLevels = { base: 0, spread: 1 };
export const sdTrio = (l: SdLevels): [number, number, number] => [l.base - l.spread, l.base, l.base + l.spread];
export const sdText = (k: number) => (k === 0 ? "Mean" : `${k > 0 ? "+" : "−"}${Math.abs(k)} SD`);
export const sdLevelsText = (l: SdLevels) => sdTrio(l).map(sdText).join(" / ");
export function parseSd(v: unknown): SdLevels | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return SD_BASES.includes(o.base as number) && SD_SPREADS.includes(o.spread as number) ? { base: o.base as number, spread: o.spread as number } : null;
}

export const DEFAULT_VALUATION: ValuationConfig = {
  inputs: {
    year: 28,
    pat: [null, null, null],
    rev: [null, null, null],
    pat29: [null, null, null],
    rev29: [null, null, null],
    pat30: [null, null, null],
    rev30: [null, null, null],
    shares: null,
    pe: [null, null, null],
    ps: [null, null, null],
    corePe: [null, null, null],
    build: DEFAULT_BUILD,
    d27: 20,
    dYr: 18,
    d26: 10,
  },
  weights: { ratio: 30, fit: 15, pe: 50, ps: 5, core: 0 },
  methods: { ratioRange: "3Y", ratioMa: 10, ratioToday: 0, fitRange: "3Y", fitMa: 10, fitToday: 0 },
  bandRange: "3Y",
  brokers: DEFAULT_BROKERS,
  sdOwn: null,
};

const numIn = (v: unknown, lo: number, hi: number): number | null | undefined => {
  if (v === null) return null;
  const n = Number(v);
  return typeof v === "number" && Number.isFinite(n) && n >= lo && n <= hi ? n : undefined; // undefined = invalid
};
const trio = (v: unknown, lo: number, hi: number): Trio | null => {
  if (!Array.isArray(v) || v.length !== 3) return null;
  const t = v.map((x) => numIn(x, lo, hi));
  return t.some((x) => x === undefined) ? null : (t as Trio);
};

/** Strictly validate an untrusted config (database or Save request); null if anything is off. */
export function parseValuation(v: unknown): ValuationConfig | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const i = (o.inputs ?? {}) as Record<string, unknown>;
  const w = (o.weights ?? {}) as Record<string, unknown>;
  const m = (o.methods ?? {}) as Record<string, unknown>;
  const pat = trio(i.pat, 0, 1e7), rev = trio(i.rev, 0, 1e7), pe = trio(i.pe, 0, 1000), ps = trio(i.ps, 0, 1000);
  // fields added later: configs saved before them fall back to the defaults
  const blank: Trio = [null, null, null];
  const opt = (x: unknown) => (x === undefined ? blank : trio(x, 0, 1e7));
  const pat29 = opt(i.pat29), rev29 = opt(i.rev29), pat30 = opt(i.pat30), rev30 = opt(i.rev30);
  const corePe = i.corePe === undefined ? blank : trio(i.corePe, 0, 1000);
  if (!corePe) return null;
  const build = parseBuild(i.build);
  if (!build) return null;
  const year = i.year === undefined ? 28 : TARGET_YEARS.find((y) => y === i.year);
  const dYr = i.dYr === undefined ? 18 : numIn(i.dYr, -50, 100);
  if (!pat29 || !rev29 || !pat30 || !rev30 || !year || dYr == null) return null;
  const shares = numIn(i.shares, 0.0001, 1e5);
  const d27 = numIn(i.d27, -50, 100), d26 = numIn(i.d26, -50, 100);
  if (!pat || !rev || !pe || !ps || shares === undefined || d27 == null || d26 == null) return null;
  const wt = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 100 && x % 5 === 0 ? x : null);
  const weights = { ratio: wt(w.ratio), fit: wt(w.fit), pe: wt(w.pe), ps: wt(w.ps), core: w.core === undefined ? 0 : wt(w.core) };
  if (Object.values(weights).some((x) => x == null)) return null;
  const rng = (x: unknown) => (RANGES.includes(x as Range) ? (x as Range) : null);
  const ma = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= 250 ? x : null);
  const td = (x: unknown) => (typeof x === "number" && TODAY_DAYS.includes(x) ? x : null);
  const methods = {
    ratioRange: rng(m.ratioRange),
    ratioMa: ma(m.ratioMa),
    ratioToday: td(m.ratioToday),
    fitRange: rng(m.fitRange),
    fitMa: ma(m.fitMa),
    fitToday: td(m.fitToday),
  };
  if (Object.values(methods).some((x) => x == null)) return null;
  const bandRange = rng(o.bandRange);
  if (!bandRange) return null;
  const sdOwn = o.sdOwn == null ? null : parseSd(o.sdOwn);
  if (o.sdOwn != null && !sdOwn) return null;
  // brokers added later: configs saved before them get the default list
  let brokers: Broker[] | null = DEFAULT_BROKERS;
  if (o.brokers !== undefined) {
    if (!Array.isArray(o.brokers) || o.brokers.length > MAX_BROKERS) return null;
    brokers = [];
    for (const b of o.brokers as unknown[]) {
      const x = (b ?? {}) as Record<string, unknown>;
      const name = typeof x.name === "string" ? x.name.trim().slice(0, 40) : null;
      const rev = trio(x.rev, 0, 1e7), patB = trio(x.pat, 0, 1e7), tp = numIn(x.tp, 0, 1e6);
      if (name == null || !rev || !patB || tp === undefined) return null;
      brokers.push({ name, rev, pat: patB, tp });
    }
  }
  return {
    inputs: { year, pat, rev, pat29, rev29, pat30, rev30, shares, pe, ps, corePe, build, d27, dYr, d26 },
    weights: weights as ValWeights,
    methods: methods as ValMethods,
    bandRange,
    brokers,
    sdOwn,
  };
}

export const sameValuation = (a: ValuationConfig, b: ValuationConfig) => JSON.stringify(parseValuation(a)) === JSON.stringify(parseValuation(b));
