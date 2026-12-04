// Quarter Predictor assumptions (Q3 / Q4 FY27), saved for everyone in Supabase (app_settings "quarter_forecast").
export interface Forecast {
  aumGrowth: number; // industry AUM growth from today's level, % a year (0 = flat at today's AUM)
  yieldChgQ: number; // MF yield change per quarter, %
  otherGrowthQ: { CAMS: number; KFINTECH: number }; // other (non-AUM) revenue growth per quarter, %
  opexGrowthQ: { CAMS: number; KFINTECH: number }; // opex growth Q3 -> Q4, %
  depY: { CAMS: number; KFINTECH: number }; // depreciation, ₹ Cr a year
  otherIncQ: { CAMS: number; KFINTECH: number }; // other income, ₹ Cr a quarter
  interestQ: { CAMS: number; KFINTECH: number }; // interest, ₹ Cr a quarter
  taxPct: { CAMS: number; KFINTECH: number }; // tax rate, %
  annual: Annual;
  yieldPath: YieldPath;
}

/** Forward yield path from the Yields tab (per RTA). null = that input's default (trend / Sep-26 mix / Sep-26 level). */
export interface YieldPathCo {
  chg: (number | null)[]; // yield change % a year: equity, hybrid, debt, liquid, etf
  mix: (number | null)[]; // % of AAUM, same order
  naBase: number | null; // CAMS non-asset MF yield, bps
  naChg: number | null; // % a year
}
export interface YieldPath {
  use: boolean; // drive the Quarter / Annual Predictor MF yields from this path
  CAMS: YieldPathCo;
  KFINTECH: YieldPathCo;
}
const BLANK_YP: YieldPathCo = { chg: [null, null, null, null, null], mix: [null, null, null, null, null], naBase: null, naChg: null };

// Annual predictor (FY28E–FY30E) assumptions.
export const AUM_METHODS = ["nifty", "growth", "target"] as const;
export type AumMethod = (typeof AUM_METHODS)[number];
export const ANNUAL_YEARS = [28, 29, 30] as const;
export interface AnnualCo {
  shareChgPp: number; // market share change, percentage points a year
  yieldChgY: number; // MF yield change, % a year
  otherGrowthY: number; // other (non-AUM) revenue growth, % a year
  opexGrowthY: number; // opex growth, % a year
  depGrowthY: number; // depreciation growth, % a year
}
export interface Annual {
  method: AumMethod;
  nifty: (number | null)[]; // NIFTY 50 at end-March FY27..FY30 (null = today's level +12% a year)
  flowPct: number; // net inflows into the NIFTY-linked AUM, % of AUM a year
  debtGrowth: number; // debt AUM growth, % a year (Total basis)
  growth: number; // simple AUM growth, % a year
  target: (number | null)[]; // industry AUM at end-March FY28..FY30, ₹ Cr (null = +15% a year)
  co: { CAMS: AnnualCo; KFINTECH: AnnualCo };
}

export interface SavedForecast extends Forecast {
  savedAt: string | null;
}

export const DEFAULT_FORECAST: Forecast = {
  aumGrowth: 0,
  yieldChgQ: -0.75,
  otherGrowthQ: { CAMS: 0, KFINTECH: 0 },
  opexGrowthQ: { CAMS: 0, KFINTECH: 0 },
  depY: { CAMS: 100, KFINTECH: 112 }, // KFintech: Sep-26 quarter (28) × 4
  otherIncQ: { CAMS: 14, KFINTECH: 8 },
  interestQ: { CAMS: 1, KFINTECH: 2 },
  taxPct: { CAMS: 25, KFINTECH: 28 },
  annual: {
    method: "nifty",
    nifty: [null, null, null, null],
    flowPct: 6,
    debtGrowth: 8,
    growth: 15,
    target: [null, null, null],
    co: {
      CAMS: { shareChgPp: -0.5, yieldChgY: -3.5, otherGrowthY: 12, opexGrowthY: 10, depGrowthY: 6 },
      KFINTECH: { shareChgPp: 0.5, yieldChgY: -3.5, otherGrowthY: 12, opexGrowthY: 10, depGrowthY: 6 },
    },
  },
  yieldPath: { use: true, CAMS: BLANK_YP, KFINTECH: BLANK_YP },
};

const n = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const pair = (v: unknown, lo = -50, hi = 100) => {
  const o = (v ?? {}) as Record<string, unknown>;
  const c = n(o.CAMS, lo, hi), k = n(o.KFINTECH, lo, hi);
  return c == null || k == null ? null : { CAMS: c, KFINTECH: k };
};

/** Strictly validate an untrusted value; null if anything is off. */
export function parseForecast(v: unknown): Forecast | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const aumGrowth = n(o.aumGrowth, -50, 100), yieldChgQ = n(o.yieldChgQ, -50, 50);
  const otherGrowthQ = pair(o.otherGrowthQ), opexGrowthQ = pair(o.opexGrowthQ);
  // below-EBITDA lines added later: values saved before them fall back to the defaults
  const opt = (x: unknown, d: { CAMS: number; KFINTECH: number }, hi: number) => (x === undefined ? d : pair(x, 0, hi));
  const depY = opt(o.depY, DEFAULT_FORECAST.depY, 1e5), otherIncQ = opt(o.otherIncQ, DEFAULT_FORECAST.otherIncQ, 1e5);
  const interestQ = opt(o.interestQ, DEFAULT_FORECAST.interestQ, 1e5), taxPct = opt(o.taxPct, DEFAULT_FORECAST.taxPct, 60);
  const annual = o.annual === undefined ? DEFAULT_FORECAST.annual : parseAnnual(o.annual);
  const yieldPath = o.yieldPath === undefined ? DEFAULT_FORECAST.yieldPath : parseYieldPath(o.yieldPath);
  if (aumGrowth == null || yieldChgQ == null || !otherGrowthQ || !opexGrowthQ || !depY || !otherIncQ || !interestQ || !taxPct || !annual || !yieldPath) return null;
  return { aumGrowth, yieldChgQ, otherGrowthQ, opexGrowthQ, depY, otherIncQ, interestQ, taxPct, annual, yieldPath };
}

function parseYieldPath(v: unknown): YieldPath | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const opt = (x: unknown, lo: number, hi: number) => (x === null ? null : n(x, lo, hi));
  const list = (x: unknown, lo: number, hi: number) => {
    if (!Array.isArray(x) || x.length !== 5) return null;
    const out = x.map((y) => opt(y, lo, hi));
    return out.some((y, i) => y === null && x[i] !== null) ? null : out;
  };
  const one = (x: unknown): YieldPathCo | null => {
    const c = (x ?? {}) as Record<string, unknown>;
    const chg = list(c.chg, -50, 50), mix = list(c.mix, 0, 100);
    const naBase = opt(c.naBase ?? null, 0, 10), naChg = opt(c.naChg ?? null, -50, 50);
    if (!chg || !mix || (c.naBase != null && naBase == null) || (c.naChg != null && naChg == null)) return null;
    return { chg, mix, naBase, naChg };
  };
  const cams = one(o.CAMS), kfin = one(o.KFINTECH);
  if (typeof o.use !== "boolean" || !cams || !kfin) return null;
  return { use: o.use, CAMS: cams, KFINTECH: kfin };
}

function parseAnnual(v: unknown): Annual | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const method = AUM_METHODS.find((m) => m === o.method);
  const levels = (x: unknown, len: number, hi: number) => {
    if (!Array.isArray(x) || x.length !== len) return null;
    const out = x.map((y) => (y === null ? null : n(y, 1, hi)));
    return out.some((y, i) => y === null && x[i] !== null) ? null : out;
  };
  const nifty = levels(o.nifty, 4, 1e6), target = levels(o.target, 3, 1e9);
  const flowPct = n(o.flowPct, -50, 100), debtGrowth = n(o.debtGrowth, -50, 100), growth = n(o.growth, -50, 100);
  const coIn = (o.co ?? {}) as Record<string, unknown>;
  const one = (x: unknown): AnnualCo | null => {
    const c = (x ?? {}) as Record<string, unknown>;
    const r = {
      shareChgPp: n(c.shareChgPp, -20, 20),
      yieldChgY: n(c.yieldChgY, -50, 50),
      otherGrowthY: n(c.otherGrowthY, -50, 200),
      opexGrowthY: n(c.opexGrowthY, -50, 200),
      depGrowthY: n(c.depGrowthY, -50, 200),
    };
    return Object.values(r).some((y) => y == null) ? null : (r as AnnualCo);
  };
  const cams = one(coIn.CAMS), kfin = one(coIn.KFINTECH);
  if (!method || !nifty || !target || flowPct == null || debtGrowth == null || growth == null || !cams || !kfin) return null;
  return { method, nifty, flowPct, debtGrowth, growth, target, co: { CAMS: cams, KFINTECH: kfin } };
}
