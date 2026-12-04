// RTA MF yields by fund category, mapped to category AUM two ways, to triangulate reported revenue and set a forward view.
//
// Category AAUM: AMFI "Average AUM, scheme-wise, category-wise" (amfiindia.com/api/average-aum-schemewise?strType=Categorywise),
// quarterly, ₹ Cr, excluding domestic fund of funds. Buckets: equity (incl. ELSS); hybrid (incl. arbitrage, solution-oriented);
// debt (excl. liquid and overnight); liquid (liquid + overnight); etf (ETFs, index funds, overseas FoFs).
// Bottom-up: CAMS = its fund houses' buckets (lib/amcRta.ts); KFintech = industry − CAMS. Market share: industry buckets × the RTA's share
// of industry AAUM (CAMS reported ÷ AMFI; KFintech = 100% − CAMS). Category yields: the user's yield sheet (bps of AAUM, annualised).
import { QUARTERS, type RtaKey } from "./quarterly";
import type { YieldPathCo } from "./forecast";
import { RTA_SHARE } from "./rtaShare";

export const BUCKETS = ["equity", "hybrid", "debt", "liquid", "etf"] as const;
export type Bucket = (typeof BUCKETS)[number];
export const BUCKET_LABEL: Record<Bucket, string> = { equity: "Equity", hybrid: "Hybrid", debt: "Debt (ex-liquid)", liquid: "Liquid", etf: "ETF / passives" };
type Mix = Record<Bucket, number>;

interface Raw {
  q: string; // fiscal quarter key, as in RTA_SHARE
  label: string;
  end: string; // quarter-end month, as in QUARTERS
  period: string;
  ind: Mix; // industry AAUM by bucket, ₹ Cr
  bu: Record<RtaKey, Mix>; // fund houses each RTA services
  unmapped: number; // ₹ Cr, fund houses with no RTA in lib/amcRta.ts
}

export const YIELD_QUARTERS: Raw[] = [
  { q: "Q1FY26", label: "Jun-25", end: "2025-06", period: "April - June 2025", ind: { equity: 3128174, hybrid: 1050914, debt: 1145142, liquid: 687122, etf: 1202394 }, bu: { CAMS: { equity: 1972263, hybrid: 826274, debt: 902899, liquid: 461824, etf: 707022 }, KFINTECH: { equity: 1155911, hybrid: 224640, debt: 241383, liquid: 225299, etf: 495175 } }, unmapped: 1057 },
  { q: "Q2FY26", label: "Sep-25", end: "2025-09", period: "July - September 2025", ind: { equity: 3364326, hybrid: 1136207, debt: 1260780, liquid: 687027, etf: 1265864 }, bu: { CAMS: { equity: 2121254, hybrid: 894087, debt: 989052, liquid: 464289, etf: 742857 }, KFINTECH: { equity: 1243072, hybrid: 242120, debt: 270850, liquid: 222737, etf: 522646 } }, unmapped: 1239 },
  { q: "Q3FY26", label: "Dec-25", end: "2025-12", period: "October - December 2025", ind: { equity: 3526170, hybrid: 1206368, debt: 1290954, liquid: 689663, etf: 1387786 }, bu: { CAMS: { equity: 2234882, hybrid: 947049, debt: 1006843, liquid: 466771, etf: 811324 }, KFINTECH: { equity: 1291287, hybrid: 259319, debt: 283215, liquid: 222892, etf: 575984 } }, unmapped: 1374 },
  { q: "Q4FY26", label: "Mar-26", end: "2026-03", period: "January - March 2026", ind: { equity: 3479597, hybrid: 1238287, debt: 1222790, liquid: 723134, etf: 1490157 }, bu: { CAMS: { equity: 2227930, hybrid: 972143, debt: 956459, liquid: 491154, etf: 866656 }, KFINTECH: { equity: 1251668, hybrid: 266144, debt: 265420, liquid: 231980, etf: 623012 } }, unmapped: 1400 },
  { q: "Q1FY27", label: "Jun-26", end: "2026-06", period: "April - June 2026", ind: { equity: 3594736, hybrid: 1258970, debt: 1147642, liquid: 793704, etf: 1519416 }, bu: { CAMS: { equity: 2293715, hybrid: 987972, debt: 897193, liquid: 527990, etf: 881386 }, KFINTECH: { equity: 1301021, hybrid: 270998, debt: 249518, liquid: 265713, etf: 637383 } }, unmapped: 1579 },
  { q: "Q2FY27", label: "Sep-26", end: "2026-09", period: "July - September 2026", ind: { equity: 3852966, hybrid: 1321206, debt: 1111708, liquid: 869226, etf: 1566743 }, bu: { CAMS: { equity: 2444367, hybrid: 1035518, debt: 867167, liquid: 583594, etf: 908714 }, KFINTECH: { equity: 1408599, hybrid: 285688, debt: 243590, liquid: 285324, etf: 657322 } }, unmapped: 1964 },
];

/** Category yields, bps of AAUM (annualised), per quarter above. CAMS: asset-based MF revenue; KFintech: all MF revenue. */
export const CAT_YIELDS: Record<RtaKey, Record<Bucket, number[]>> = {
  CAMS: {
    equity: [2.76, 2.67, 2.65, 2.68, 2.66, 2.61],
    hybrid: [2.48, 2.44, 2.43, 2.44, 2.43, 2.4],
    debt: [2.2, 2.2, 2.2, 2.2, 2.2, 2.2],
    liquid: [1.8, 1.8, 1.8, 1.8, 1.8, 1.8],
    etf: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
  },
  KFINTECH: {
    equity: [5.31, 5.29, 5.21, 5.09, 4.97, 5.03],
    hybrid: [3.5, 3.5, 3.46, 3.39, 3.18, 3.21],
    debt: [1.7, 1.7, 1.7, 1.7, 1.4, 1.4],
    liquid: [1.4, 1.4, 1.4, 1.4, 1.3, 1.3],
    etf: [1.2, 1.2, 1.2, 1.2, 1.0, 1.0],
  },
};

const sum = (m: Mix) => BUCKETS.reduce((a, b) => a + m[b], 0);
const scale = (m: Mix, k: number) => Object.fromEntries(BUCKETS.map((b) => [b, m[b] * k])) as Mix;
const avgMix = (a: Mix, b: Mix) => Object.fromEntries(BUCKETS.map((x) => [x, (a[x] + b[x]) / 2])) as Mix;
/** Quarterly revenue (₹ Cr) from AAUM by bucket (₹ Cr) at bps yields. */
const revOf = (m: Mix, y: Record<Bucket, number>) => BUCKETS.reduce((a, b) => a + (m[b] * y[b]) / 1e4 / 4, 0);

export interface YieldRow {
  q: string;
  label: string;
  aaum: number; // RTA AAUM, ₹ Cr (CAMS reported; KFintech = industry − CAMS)
  share: number; // of industry AAUM, 0–1
  bu: Mix; // ₹ Cr
  ms: Mix; // ₹ Cr
  avg: Mix; // ₹ Cr
  yields: Record<Bucket, number>;
  revBu: number; // implied quarterly revenue, ₹ Cr
  revMs: number;
  revAvg: number;
  reported: number; // CAMS: asset-based MF; KFintech: MF
  nonAsset: number | null; // CAMS only
  yReported: number; // bps, on aaum
  yImplied: number; // bps, average route, on aaum
  yNonAsset: number | null;
}

export function yieldRows(c: RtaKey): YieldRow[] {
  return YIELD_QUARTERS.map((r, i) => {
    const s = RTA_SHARE.find((x) => x.q === r.q)!;
    const ind = sum(r.ind);
    const camsAaum = s.reported.CAMS * 1e5;
    const aaum = c === "CAMS" ? camsAaum : ind - camsAaum;
    const share = aaum / ind;
    // bottom-up: CAMS from its own AMCs; KFintech = industry − CAMS by category (so the two always add up to the industry)
    const camsBu = r.bu.CAMS;
    const bu = c === "CAMS" ? camsBu : (Object.fromEntries(BUCKETS.map((b) => [b, r.ind[b] - camsBu[b]])) as Mix);
    const ms = scale(r.ind, share), avg = avgMix(bu, ms);
    const yields = Object.fromEntries(BUCKETS.map((b) => [b, CAT_YIELDS[c][b][i]])) as Record<Bucket, number>;
    const q = QUARTERS.find((x) => x.end === r.end)!;
    const reported = c === "CAMS" ? q.CAMS.mfAsset : q.KFINTECH.mf;
    const nonAsset = c === "CAMS" ? q.CAMS.mfNonAsset : null;
    const revAvg = revOf(avg, yields);
    return {
      q: r.q,
      label: r.label,
      aaum,
      share,
      bu,
      ms,
      avg,
      yields,
      revBu: revOf(bu, yields),
      revMs: revOf(ms, yields),
      revAvg,
      reported,
      nonAsset,
      yReported: ((reported * 4) / aaum) * 1e4,
      yImplied: ((revAvg * 4) / aaum) * 1e4,
      yNonAsset: nonAsset == null ? null : ((nonAsset * 4) / aaum) * 1e4,
    };
  });
}

export const mixPct = (m: Mix) => {
  const t = sum(m);
  return Object.fromEntries(BUCKETS.map((b) => [b, (m[b] / t) * 100])) as Mix;
};

/** Annualised change of a yield series between its first and last quarter (5 quarters = 1.25 years). */
export const trendPct = (xs: number[]) => (Math.pow(xs[xs.length - 1] / xs[0], 1 / ((xs.length - 1) / 4)) - 1) * 100;


export const FWD_YEARS = [27, 28, 29, 30]; // FY; yields read at mid-year (September): 0, 1, 2, 3 years after Sep-26

/**
 * Forward yields from the Sep-26 category yields and mix. Inputs left null take the defaults: equity and hybrid follow
 * their Jun-25 → Sep-26 trend, the rest flat; mix = Sep-26 (average route); CAMS non-asset MF at its Sep-26 level and trend.
 * The blended (CAMS asset-based / KFintech all-MF) line is scaled so FY27E equals the Sep-26 reported yield.
 */
export function forwardYields(c: RtaKey, yp?: YieldPathCo) {
  const rows = yieldRows(c);
  const last = rows[rows.length - 1];
  const lastMix = mixPct(last.avg);
  const defChg = (b: Bucket) => (b === "equity" || b === "hybrid" ? trendPct(rows.map((r) => r.yields[b])) : 0);
  const chgOf = (b: Bucket) => yp?.chg[BUCKETS.indexOf(b)] ?? defChg(b);
  const mixOf = (b: Bucket) => yp?.mix[BUCKETS.indexOf(b)] ?? lastMix[b];
  const mixTot = BUCKETS.reduce((a, b) => a + mixOf(b), 0);
  const naTrend = trendPct(rows.map((r) => r.yNonAsset ?? 0));
  const naBase = yp?.naBase ?? last.yNonAsset ?? 0;
  const naC = yp?.naChg ?? naTrend;
  const calib = last.yReported / last.yImplied;
  const years = FWD_YEARS.map((fy, t) => {
    const y = Object.fromEntries(BUCKETS.map((b) => [b, last.yields[b] * Math.pow(1 + chgOf(b) / 100, t)])) as Record<Bucket, number>;
    const blended = calib * BUCKETS.reduce((a, b) => a + (mixOf(b) / mixTot) * y[b], 0);
    const nonAsset = c === "CAMS" ? naBase * Math.pow(1 + naC / 100, t) : 0;
    return { fy, y, blended, nonAsset, total: blended + nonAsset };
  });
  return { rows, last, lastMix, defChg, chgOf, mixOf, mixTot, naTrend, naBase, naC, calib, years };
}

/** Blended yield (CAMS asset-based / KFintech all MF) relative to FY27E: [1, FY28/FY27, FY29/FY27, FY30/FY27]. */
export function yieldRatios(c: RtaKey, yp?: YieldPathCo) {
  const ys = forwardYields(c, yp).years;
  return ys.map((y) => y.blended / ys[0].blended);
}
