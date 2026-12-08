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
  // Ratio and Best fit share one Period / History AUM avg / Today's AUM (the ratio* and fit* fields are written together).
  from: string | null; // custom period start (YYYY-MM-DD); overrides the Range when set
  todayAum: number | null; // Custom today's AUM (₹ Cr, this RTA), used when ratioToday is TODAY_CUSTOM
  fitMode: FitMode; // how Best fit's Bear / Base / Bull are set
  fitSdPct: number | null; // Best fit model's 1 SD move in %, typed; null = auto
}
/** Best fit Bear / Base / Bull, as on the AMC dashboard:
 *  fit   = regression target at today's AUM × (1 + SD level × SD%), SD% = SD of price ÷ line over the period
 *  model = (mean + SD level × SD) of price ÷ line, × the line's own latest value */
export type FitMode = "fit" | "model";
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
  bandFrom: string | null; // custom band start (YYYY-MM-DD); overrides bandRange when set
  weightsOwn: boolean; // false = Ratio / Best fit / PE / Mcap-Sales weights follow the shared default (India P/E is always this RTA's)
}
export interface SavedValuation extends ValuationConfig {
  savedAt: string | null;
}

export const TODAY_CUSTOM = -1;
export const TODAY_DAYS = [0, 5, 10, 20, 45, TODAY_CUSTOM];
const isDate = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && !isNaN(Date.parse(x));
export const parseFrom = (x: unknown): string | null | undefined => (x == null ? null : isDate(x) && x >= "2015-01-01" ? x : undefined);

// SD levels (same framework as the AMC dashboard): Base = mean + base·SD, Bear / Bull = Base ∓ spread·SD.
// Applied to the Ratio method and the grey PE / Mcap / Sales band multiples. Each RTA can have its own levels
// (sdOwn in its valuation config); otherwise it follows the shared default (app_settings "valuation.sd_default").
export interface SdLevels {
  base: number;
  spread: number;
}
export const SD_BASES = [2, 1.5, 1, 0.5, 0, -0.5, -1, -1.5, -2];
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

/** Shared default weights (app_settings "valuation.weights_default"); India P/E stays per RTA. */
export type WeightsDefault = Omit<ValWeights, "core">;
export const DEFAULT_WEIGHTS: WeightsDefault = { ratio: 30, fit: 15, pe: 50, ps: 5 };
const wt = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 100 && x % 5 === 0 ? x : null);
export function parseWeightsDefault(v: unknown): WeightsDefault | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const w = { ratio: wt(o.ratio), fit: wt(o.fit), pe: wt(o.pe), ps: wt(o.ps) };
  return Object.values(w).some((x) => x == null) ? null : (w as WeightsDefault);
}
export const effWeights = (c: ValuationConfig, def: WeightsDefault): ValWeights => (c.weightsOwn ? c.weights : { ...def, core: c.weights.core });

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
  methods: { ratioRange: "3Y", ratioMa: 10, ratioToday: 0, fitRange: "3Y", fitMa: 10, fitToday: 0, from: null, todayAum: null, fitMode: "fit", fitSdPct: null },
  bandRange: "3Y",
  bandFrom: null,
  weightsOwn: false,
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
  const weights = { ratio: wt(w.ratio), fit: wt(w.fit), pe: wt(w.pe), ps: wt(w.ps), core: w.core === undefined ? 0 : wt(w.core) };
  if (Object.values(weights).some((x) => x == null)) return null;
  const rng = (x: unknown) => (RANGES.includes(x as Range) ? (x as Range) : null);
  const ma = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= 250 ? x : null);
  const td = (x: unknown) => (typeof x === "number" && TODAY_DAYS.includes(x) ? x : null);
  const core = {
    ratioRange: rng(m.ratioRange),
    ratioMa: ma(m.ratioMa),
    ratioToday: td(m.ratioToday),
    fitRange: rng(m.fitRange),
    fitMa: ma(m.fitMa),
    fitToday: td(m.fitToday),
  };
  if (Object.values(core).some((x) => x == null)) return null;
  // fields added later (shared period, custom start / AUM, Best fit mode): older configs get the defaults
  const from = parseFrom(m.from);
  const todayAum = m.todayAum == null ? null : numIn(m.todayAum, 1, 1e9);
  const fitMode: FitMode | null = m.fitMode == null ? "fit" : m.fitMode === "fit" || m.fitMode === "model" ? m.fitMode : null;
  const fitSdPct = m.fitSdPct == null ? null : numIn(m.fitSdPct, 0.1, 100);
  if (from === undefined || todayAum === undefined || !fitMode || fitSdPct === undefined) return null;
  const methods = { ...core, from, todayAum, fitMode, fitSdPct };
  const bandRange = rng(o.bandRange);
  const bandFrom = parseFrom(o.bandFrom);
  if (!bandRange || bandFrom === undefined) return null;
  const weightsOwn = o.weightsOwn === undefined ? false : o.weightsOwn === true || o.weightsOwn === false ? o.weightsOwn : null;
  if (weightsOwn == null) return null;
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
    bandFrom,
    weightsOwn,
    brokers,
    sdOwn,
  };
}

export const sameValuation = (a: ValuationConfig, b: ValuationConfig) => JSON.stringify(parseValuation(a)) === JSON.stringify(parseValuation(b));
