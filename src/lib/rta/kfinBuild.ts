// KFintech SOTP build: India business (MF RTA + Issuer) from AUM growth × yield compression and India opex,
// plus International as a static revenue line growing at a set rate, valued on EV / Sales.
// Base = the workbook's core TTM to Sep-26 (synced named-range inputs); defaults reproduce the workbook's core PAT.
import type { KfinSotp } from "./sotp";
import { QUARTERS } from "./quarterly";

export const BUILD_YEARS = [27, 28, 29, 30] as const;
export type N4 = [number | null, number | null, number | null, number | null];
export interface BuildIn {
  aumG: N4; // % a year (null = default)
  yieldC: N4; // yield compression % a year
  opexG: N4; // India opex (ex-D&A) increase % a year
  da: N4; // D&A ₹ Cr
  tax: number | null; // %
  netCash: number | null; // ₹ Cr
  intlBase: number | null; // International revenue, TTM to Sep-26, ₹ Cr (null = reported)
  intlG: number; // % a year
  intlEvs: number; // EV / Sales (x)
}
const BLANK4: N4 = [null, null, null, null];
export const DEFAULT_BUILD: BuildIn = { aumG: BLANK4, yieldC: BLANK4, opexG: BLANK4, da: BLANK4, tax: null, netCash: null, intlBase: null, intlG: 15, intlEvs: 3 };
export const DEFAULT_YIELD_C = 3; // % a year; AUM growth defaults are backed out so revenue matches the workbook

/** Reported International revenue, last four quarters (₹ Cr). */
export const intlTtm = () => {
  const q = QUARTERS.slice(-4);
  return { value: q.reduce((s, x) => s + x.KFINTECH.intl, 0), to: q[q.length - 1]?.q ?? "" };
};

export function buildDefaults(sotp: KfinSotp | null) {
  const i = sotp?.inputs;
  const rg = i ? [...i.revGrowth, i.revGrowth[i.revGrowth.length - 1]] : [0.047, 0.14, 0.15, 0.15];
  const og = i ? [...i.opexGrowth, i.opexGrowth[i.opexGrowth.length - 1]] : [0.05, 0.11, 0.1, 0.1];
  const da = i ? [...i.da, i.da[i.da.length - 1] + 10] : [105, 115, 125, 135];
  const c = DEFAULT_YIELD_C / 100;
  return {
    rev0: i?.ttmRevenueCr ?? 1074,
    opex0: i ? i.ttmCostsCr - i.ttmDaCr : 514,
    aumG: rg.map((g) => Math.round(((1 + g) / (1 - c) - 1) * 1000) / 10),
    yieldC: rg.map(() => DEFAULT_YIELD_C),
    opexG: og.map((g) => Math.round(g * 1000) / 10),
    da,
    tax: Math.round((i?.taxRate ?? 0.252) * 1000) / 10,
    netCash: i?.netCashCr ?? 600,
    intlBase: Math.round(intlTtm().value),
  };
}
export type BuildDefaults = ReturnType<typeof buildDefaults>;

export function runBuild(b: BuildIn, d: BuildDefaults) {
  const pick = (a: N4, def: number[], k: number) => a[k] ?? def[k];
  const tax = (b.tax ?? d.tax) / 100;
  let rev = d.rev0, opex = d.opex0;
  const years = BUILD_YEARS.map((fy, k) => {
    const aumG = pick(b.aumG, d.aumG, k), yieldC = pick(b.yieldC, d.yieldC, k), opexG = pick(b.opexG, d.opexG, k), da = pick(b.da, d.da, k);
    const revG = (1 + aumG / 100) * (1 - yieldC / 100) - 1;
    rev = rev * (1 + revG);
    opex = opex * (1 + opexG / 100);
    const ebitda = rev - opex, pbt = ebitda - da, pat = pbt * (1 - tax);
    return { fy, aumG, yieldC, revG, rev, opexG, opex, ebitda, margin: ebitda / rev, da, pbt, pat };
  });
  const intlBase = b.intlBase ?? d.intlBase;
  // TTM to Sep-26 sits half a year before FY27's end, so FY27 = TTM × (1 + g)^0.5, then a full year each
  const intl = BUILD_YEARS.map((fy, k) => {
    const rev = intlBase * (1 + b.intlG / 100) ** (k + 0.5);
    return { fy, rev, value: rev * b.intlEvs };
  });
  return { years, intl, tax, netCash: b.netCash ?? d.netCash, intlBase };
}
export type Build = ReturnType<typeof runBuild>;

const n = (v: unknown, lo: number, hi: number): number | null | undefined =>
  v === null ? null : typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined;
const n4 = (v: unknown, lo: number, hi: number): N4 | null => {
  if (!Array.isArray(v) || v.length !== 4) return null;
  const t = v.map((x) => n(x, lo, hi));
  return t.some((x) => x === undefined) ? null : (t as N4);
};
/** Validate saved build inputs; undefined (older configs) → defaults; null = invalid. */
export function parseBuild(v: unknown): BuildIn | null {
  if (v === undefined) return DEFAULT_BUILD;
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const aumG = n4(o.aumG, -100, 1000), yieldC = n4(o.yieldC, -100, 100), opexG = n4(o.opexG, -100, 1000), da = n4(o.da, 0, 1e5);
  const tax = n(o.tax, 0, 100), netCash = n(o.netCash, -1e6, 1e6), intlBase = n(o.intlBase, 0, 1e6);
  const intlG = n(o.intlG, -100, 1000), intlEvs = n(o.intlEvs, 0, 1000);
  if (!aumG || !yieldC || !opexG || !da || tax === undefined || netCash === undefined || intlBase === undefined || intlG == null || intlEvs == null) return null;
  return { aumG, yieldC, opexG, da, tax, netCash, intlBase, intlG, intlEvs };
}
