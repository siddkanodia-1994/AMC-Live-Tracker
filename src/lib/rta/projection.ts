// Quarter (Q3 / Q4 FY27) and annual (FY28E–FY30E) projections, shared by the Quarter Predictor
// and the Valuation Model (which takes the FY28–FY30 PAT and revenue from here).
import type { AumRow, Basis, Joined } from "./data";
import { ANNUAL_YEARS, type Forecast } from "./forecast";
import { shareOf, type MarketShare } from "./marketShare";
import { BELOW, KFIN_PL, mfRev, otherRev, QUARTERS, quarterAvg, quarterMonths, qShare, totalRev, type Quarter, type RtaKey } from "./quarterly";
import { mean } from "./stats";
import { yieldRatios } from "./yields";

export const DAY = 86400000;
const addMonths = (end: string, k: number) => {
  const [y, m] = end.split("-").map(Number);
  const t = y * 12 + (m - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
};
/** "Q3 FY27" for a quarter ending in YYYY-MM (Indian fiscal year, April–March). */
export const fyLabel = (end: string) => {
  const [y, m] = end.split("-").map(Number);
  return `Q${{ 6: 1, 9: 2, 12: 3, 3: 4 }[m]} FY${String(m <= 3 ? y : y + 1).slice(2)}`;
};
export const monTxt = (end: string) => {
  const [y, m] = end.split("-").map(Number);
  return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]}-${String(y).slice(2)}`;
};
/** Weekdays after `from` up to the end of month `end` (YYYY-MM): the sessions still to come (holidays ignored). */
function weekdaysAfter(from: string, end: string) {
  const [y, m] = end.split("-").map(Number);
  const last = Date.UTC(y, m, 0);
  const out: string[] = [];
  for (let t = Date.parse(from + "T00:00:00Z") + DAY; t <= last; t += DAY) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

export interface Col {
  key: string;
  label: string;
  sub: string;
  est: boolean;
  aum: number | null; // quarter-average industry AUM (FY: mean of quarters)
  share: number;
  mf: number;
  other: number;
  total: number;
  opex: number | null;
  opexEst: boolean;
  ebitda: number | null;
  // below EBITDA (CAMS)
  oi: number | null;
  int: number | null;
  dep: number | null;
  pbt: number | null;
  pat: number | null;
  eps: number | null;
}

export function quarterModel(all: Joined[], cur: RtaKey, fc: Forecast, marketShare: MarketShare) {
    const lastRow = all[all.length - 1];
    const lastQ = QUARTERS[QUARTERS.length - 1];
    const lastAvg = quarterAvg(all, lastQ.end);
    const lastYield = lastAvg ? ((mfRev(lastQ, cur) * 4) / (lastAvg * qShare(lastQ, cur))) * 1e4 : null;
    const share = shareOf(marketShare, cur);
    // Opex at the latest reported quarter's run rate (both RTAs); the AUM Predictor input only if it's missing.
    const lastOpex = cur === "CAMS" ? lastQ.CAMS.opex : KFIN_PL[lastQ.end]?.opex;
    const opexQ = lastOpex ?? marketShare.opexQ[cur];
    const g = fc.aumGrowth / 100;
    // MF yield per quarter: from the Yields tab path when switched on (FY28E/FY27E spread evenly over 4 quarters), else the input
    const yc = fc.yieldPath.use ? Math.pow(yieldRatios(cur, fc.yieldPath[cur])[1], 1 / 4) - 1 : fc.yieldChgQ / 100;
    const og = fc.otherGrowthQ[cur] / 100;
    const xg = fc.opexGrowthQ[cur] / 100;
    // Shares from the latest reported PAT / EPS; below-EBITDA lines from the inputs.
    const lastBelow = BELOW[cur][lastQ.end];
    const shares = lastBelow ? lastBelow.pat / lastBelow.eps : null;
    const below = (ebitda: number) => {
      const oi = fc.otherIncQ[cur], int = fc.interestQ[cur], dep = fc.depY[cur] / 4;
      const pbt = ebitda + oi - int - dep;
      const pat = pbt * (1 - fc.taxPct[cur] / 100);
      return { oi, int, dep, pbt, pat, eps: shares ? pat / shares : null };
    };

    // Projected quarters: the two after the last reported one (Q3 and Q4 FY27).
    const proj = [1, 2].map((k) => {
      const end = addMonths(lastQ.end, 3 * k);
      const months = quarterMonths(end);
      const actual = all.filter((r) => months.includes(r.d.slice(0, 7)));
      const future = weekdaysAfter(lastRow.d, end).filter((d) => months.includes(d.slice(0, 7)));
      const futAum = future.map((d) => lastRow.aum * Math.pow(1 + g, (Date.parse(d) - Date.parse(lastRow.d)) / DAY / 365));
      const vals = [...actual.map((r) => r.aum), ...futAum];
      const aum = vals.length ? mean(vals) : null;
      const y = lastYield == null ? null : lastYield * Math.pow(1 + yc, k);
      const mf = aum != null && y != null ? (aum * share * y) / 1e4 / 4 : 0;
      const other = otherRev(lastQ, cur) * Math.pow(1 + og, k);
      const total = mf + other;
      const opex = opexQ * Math.pow(1 + xg, k - 1);
      return {
        col: { key: end, label: `${fyLabel(end)}E`, sub: monTxt(end), est: true, aum, share, mf, other, total, opex, opexEst: false, ebitda: total - opex, ...below(total - opex) } as Col,
        actualN: actual.length,
        futureN: future.length,
        actualAvg: actual.length ? mean(actual.map((r) => r.aum)) : null,
        y,
      };
    });

    // Reported quarters of the current fiscal year (FY27: Jun-26, Sep-26) and the previous year (FY26).
    const fyOf = (end: string) => fyLabel(end).split(" ")[1];
    const curFy = fyOf(proj[0].col.key);
    const reported = (q: Quarter): Col => {
      const isCams = cur === "CAMS";
      const opex = isCams ? q.CAMS.opex : KFIN_PL[q.end]?.opex ?? null;
      const total = totalRev(q, cur);
      return {
        key: q.end,
        label: fyLabel(q.end),
        sub: q.q,
        est: false,
        aum: quarterAvg(all, q.end),
        share: qShare(q, cur),
        mf: mfRev(q, cur),
        other: otherRev(q, cur),
        total,
        opex,
        opexEst: false,
        ebitda: isCams ? q.CAMS.ebitda : opex == null ? null : total - opex,
        ...(BELOW[cur][q.end]
          ? BELOW[cur][q.end]
          : { oi: null, int: null, dep: null, pbt: null, pat: null, eps: null }),
      };
    };
    const curQs = QUARTERS.filter((q) => fyOf(q.end) === curFy).map(reported);
    const prevFy = `FY${String(Number(curFy.slice(2)) - 1).padStart(2, "0")}`;
    const prevQs = QUARTERS.filter((q) => fyOf(q.end) === prevFy).map(reported);
    const sumFy = (cols: Col[], label: string, est: boolean): Col | null => {
      if (cols.length !== 4) return null;
      const s = (f: (c: Col) => number | null) => (cols.some((c) => f(c) == null) ? null : cols.reduce((a, c) => a + (f(c) as number), 0));
      const aums = cols.map((c) => c.aum);
      return {
        key: label,
        label,
        sub: est ? "2 actual + 2 est." : "actual",
        est,
        aum: aums.every((a) => a != null) ? mean(aums as number[]) : null,
        share: mean(cols.map((c) => c.share)),
        mf: s((c) => c.mf)!,
        other: s((c) => c.other)!,
        total: s((c) => c.total)!,
        opex: s((c) => c.opex),
        opexEst: cols.some((c) => c.opexEst),
        ebitda: s((c) => c.ebitda),
        oi: s((c) => c.oi),
        int: s((c) => c.int),
        dep: s((c) => c.dep),
        pbt: s((c) => c.pbt),
        pat: s((c) => c.pat),
        eps: s((c) => c.eps),
      };
    };
    const fyPrev = sumFy(prevQs, prevFy, false);
    const fyCur = sumFy([...curQs, ...proj.map((p) => p.col)], `${curFy}E`, true);
    return { proj, curQs, fyPrev, fyCur, lastQ, lastYield, share, opexQ, lastRow, shares };
}
export type QuarterModel = ReturnType<typeof quarterModel>;

export const NIFTY_AUTO = 0.12; // blank NIFTY 50 level = today's level +12% a year
export const TARGET_AUTO = 0.15; // blank AUM target = +15% a year

export interface Year {
  label: string;
  sub: string;
  est: boolean;
  endAum: number | null;
  aum: number | null;
  share: number | null;
  yieldBps: number | null;
  mf: number | null;
  other: number | null;
  total: number | null;
  opex: number | null;
  ebitda: number | null;
  oi: number | null;
  int: number | null;
  dep: number | null;
  pbt: number | null;
  pat: number | null;
  eps: number | null;
}

/** FY26 actual, FY27E (from the quarter model) and FY28E–FY30E. niftyNow = today's NIFTY 50 close. */
export function annualModel({
  cur,
  basis,
  aumRows,
  niftyNow,
  fy26,
  fy27,
  q4Aum,
  shares,
  fc,
}: {
  cur: RtaKey;
  basis: Basis;
  aumRows: AumRow[];
  niftyNow: number;
  fy26: Col | null;
  fy27: Col;
  q4Aum: number | null;
  shares: number | null;
  fc: Forecast;
}) {
  const a = fc.annual;
  const co = a.co[cur];
  const ratios = yieldRatios(cur, fc.yieldPath[cur]); // [1, FY28/FY27, FY29/FY27, FY30/FY27] from the Yields tab
  const L = aumRows[aumRows.length - 1];
  const nNow = niftyNow;
  // the NIFTY-linked part and the debt part of today's AUM on the dashboard's basis
  const eqNow = basis === "tot" ? L.exd : basis === "ehs" ? L.ehs : L.eq;
  const debtNow = basis === "tot" ? L.debt : 0;
  const yrsFromNow = (fy: number) => (Date.parse(`20${fy}-03-31T00:00:00Z`) - Date.parse(L.d + "T00:00:00Z")) / DAY / 365;
  const fys = [27, ...ANNUAL_YEARS];
  const niftyAt = (i: number) => a.nifty[i] ?? nNow * Math.pow(1 + NIFTY_AUTO, yrsFromNow(fys[i]));

  // Year-end (31 March) industry AUM by method; the year's average AUM = mean of its opening and closing levels.
  const endAum = fys.map((fy, i) => {
    const t = yrsFromNow(fy);
    if (a.method === "nifty") return eqNow * (niftyAt(i) / nNow) * Math.pow(1 + a.flowPct / 100, t) + debtNow * Math.pow(1 + a.debtGrowth / 100, t);
    if (a.method === "target") {
      if (i === 0) return q4Aum;
      return a.target[i - 1] ?? (q4Aum == null ? null : q4Aum * Math.pow(1 + TARGET_AUTO, fy - 27));
    }
    return null;
  });
  const avgAum = ANNUAL_YEARS.map((fy, k) => {
    if (a.method === "growth") return fy27.aum == null ? null : fy27.aum * Math.pow(1 + a.growth / 100, fy - 27);
    const s = endAum[k], e = endAum[k + 1];
    return s == null || e == null ? null : (s + e) / 2;
  });

  const y27 = fy27.aum ? (fy27.mf / (fy27.aum * fy27.share)) * 1e4 : null;
  const below = true;
  const years: Year[] = [
    ...(fy26
      ? [
          {
            label: fy26.label,
            sub: "actual",
            est: false,
            endAum: null,
            aum: fy26.aum,
            share: fy26.share,
            yieldBps: fy26.aum ? (fy26.mf / (fy26.aum * fy26.share)) * 1e4 : null,
            mf: fy26.mf,
            other: fy26.other,
            total: fy26.total,
            opex: fy26.opex,
            ebitda: fy26.ebitda,
            oi: fy26.oi,
            int: fy26.int,
            dep: fy26.dep,
            pbt: fy26.pbt,
            pat: fy26.pat,
            eps: fy26.eps,
          },
        ]
      : []),
    {
      label: fy27.label,
      sub: "Quarter Predictor",
      est: true,
      endAum: a.method === "growth" ? null : endAum[0],
      aum: fy27.aum,
      share: fy27.share,
      yieldBps: y27,
      mf: fy27.mf,
      other: fy27.other,
      total: fy27.total,
      opex: fy27.opex,
      ebitda: fy27.ebitda,
      oi: fy27.oi,
      int: fy27.int,
      dep: fy27.dep,
      pbt: fy27.pbt,
      pat: fy27.pat,
      eps: fy27.eps,
    },
    ...ANNUAL_YEARS.map((fy, k): Year => {
      const n = fy - 27;
      const aum = avgAum[k];
      const share = Math.max(0, fy27.share + (n * co.shareChgPp) / 100);
      const yieldBps = y27 == null ? null : fc.yieldPath.use ? y27 * ratios[n] : y27 * Math.pow(1 + co.yieldChgY / 100, n);
      const mf = aum == null || yieldBps == null ? null : (aum * share * yieldBps) / 1e4;
      const other = fy27.other * Math.pow(1 + co.otherGrowthY / 100, n);
      const total = mf == null ? null : mf + other;
      const opex = fy27.opex == null ? null : fy27.opex * Math.pow(1 + co.opexGrowthY / 100, n);
      const ebitda = total == null || opex == null ? null : total - opex;
      const oi = below ? fy27.oi : null; // flat
      const int = below ? fy27.int : null; // flat
      const dep = below && fy27.dep != null ? fy27.dep * Math.pow(1 + co.depGrowthY / 100, n) : null;
      const pbt = below && ebitda != null && oi != null && int != null && dep != null ? ebitda + oi - int - dep : null;
      const pat = pbt == null ? null : pbt * (1 - fc.taxPct[cur] / 100);
      return {
        label: `FY${fy}E`,
        sub: "",
        est: true,
        endAum: a.method === "growth" ? null : endAum[k + 1],
        aum,
        share,
        yieldBps,
        mf,
        other,
        total,
        opex,
        ebitda,
        oi,
        int,
        dep,
        pbt,
        pat,
        eps: pat != null && shares ? pat / shares : null,
      };
    }),
  ];
  return { years, endAum, eqNow, debtNow, nNow, niftyAt, fys, asOf: L.d };
}

/** FY27E (Quarter Predictor) and FY28E–FY30E PAT, revenue and EPS for the Valuation Model, from the saved assumptions. */
export function projectYears(all: Joined[], aumRows: AumRow[], basis: Basis, cur: RtaKey, fc: Forecast, ms: MarketShare, niftyNow: number) {
  const q = quarterModel(all, cur, fc, ms);
  if (!q.fyCur) return {};
  // The Valuation Model always takes the simple-AUM-growth path, whichever method the Annual Predictor shows.
  const fcG: Forecast = { ...fc, annual: { ...fc.annual, method: "growth" } };
  const { years } = annualModel({ cur, basis, aumRows, niftyNow, fy26: q.fyPrev, fy27: q.fyCur, q4Aum: q.proj[1].col.aum, shares: q.shares, fc: fcG });
  const out: Record<number, { pat: number | null; rev: number | null; eps: number | null }> = {};
  out[27] = { pat: q.fyCur.pat, rev: q.fyCur.total, eps: q.fyCur.eps };
  for (const fy of ANNUAL_YEARS) {
    const y = years.find((x) => x.label === `FY${fy}E`);
    if (y) out[fy] = { pat: y.pat, rev: y.total, eps: y.eps };
  }
  return out;
}
