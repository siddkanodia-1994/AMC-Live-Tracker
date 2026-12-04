// RTA mutual fund AUM market share, quarterly (Q1 FY23 to Q2 FY27). Static research data, not saved settings.
//
// Reported AAUM: each RTA's quarterly average MF AUM serviced, as charted in Motilal Oswal (MOFSL) result updates:
//   CAMS-20250130-MOSL-RU-PG012, KFIN-20250124-MOSL-RU-PG010 (Q1 FY23, and the overlap Q2 FY23 to Q3 FY25 agrees),
//   CAMS-20261030-MOFSL-RU-PG010, KFIN-20261027-MOFSL-RU-PG012 (Q2 FY23 to Q2 FY27). ₹ lakh Cr (= INR trillion).
// Industry and bottom-up: AMFI "Average AUM, fund-wise" (amfiindia.com/api/average-aum-fundwise), quarterly average AUM
//   excluding domestic fund of funds, summed over every fund house (₹ Cr). Bottom-up assigns each fund house to its RTA
//   with lib/amcRta.ts (AMFI member pages, as of Nov-2026); fund houses not in that list are "unmapped".
import type { RtaKey } from "./quarterly";

export interface ShareQuarter {
  q: string; // fiscal quarter, e.g. "Q2FY27"
  period: string; // AMFI period label (calendar months)
  reported: Record<RtaKey, number>; // MOFSL-charted MF AAUM serviced, ₹ lakh Cr
  equityPct: Record<RtaKey, number>; // equity % of that AAUM (MOFSL)
  industryCr: number; // AMFI industry AAUM, ₹ Cr
  bottomUpCr: Record<RtaKey, number>; // AMFI AAUM of the fund houses each RTA services, ₹ Cr
  unmappedCr: number; // AMFI AAUM of fund houses with no RTA in lib/amcRta.ts
  unmapped: string[];
}

export const RTA_SHARE: ShareQuarter[] = [
  { q: "Q1FY23", period: "April - June 2022", reported: { CAMS: 26.2, KFINTECH: 11.8 }, equityPct: { CAMS: 43.1, KFINTECH: 54 }, industryCr: 3773664, bottomUpCr: { CAMS: 2524315, KFINTECH: 1172523 }, unmappedCr: 76827, unmapped: ["IDBI Mutual Fund", "IL&FS Mutual Fund (IDF)", "L&T Mutual Fund"] },
  { q: "Q2FY23", period: "July - September 2022", reported: { CAMS: 27.1, KFINTECH: 12.3 }, equityPct: { CAMS: 45.0, KFINTECH: 56 }, industryCr: 3904780, bottomUpCr: { CAMS: 2604437, KFINTECH: 1223457 }, unmappedCr: 76886, unmapped: ["IDBI Mutual Fund", "IL&FS Mutual Fund (IDF)", "L&T Mutual Fund"] },
  { q: "Q3FY23", period: "October - December 2022", reported: { CAMS: 27.8, KFINTECH: 12.7 }, equityPct: { CAMS: 46.4, KFINTECH: 56 }, industryCr: 4026068, bottomUpCr: { CAMS: 2752619, KFINTECH: 1268127 }, unmappedCr: 5322, unmapped: ["IDBI Mutual Fund", "IL&FS Mutual Fund (IDF)"] },
  { q: "Q4FY23", period: "January - March 2023", reported: { CAMS: 28.0, KFINTECH: 12.8 }, equityPct: { CAMS: 44.3, KFINTECH: 55 }, industryCr: 4050449, bottomUpCr: { CAMS: 2771059, KFINTECH: 1274366 }, unmappedCr: 5024, unmapped: ["IDBI Mutual Fund", "IL&FS Mutual Fund (IDF)"] },
  { q: "Q1FY24", period: "April - June 2023", reported: { CAMS: 30.0, KFINTECH: 13.5 }, equityPct: { CAMS: 46.3, KFINTECH: 55 }, industryCr: 4309512, bottomUpCr: { CAMS: 2959308, KFINTECH: 1345127 }, unmappedCr: 5077, unmapped: ["IDBI Mutual Fund", "IL&FS Mutual Fund (IDF)"] },
  { q: "Q2FY24", period: "July - September 2023", reported: { CAMS: 32.5, KFINTECH: 14.8 }, equityPct: { CAMS: 47.7, KFINTECH: 55 }, industryCr: 4699272, bottomUpCr: { CAMS: 3216316, KFINTECH: 1481445 }, unmappedCr: 1511, unmapped: ["IL&FS Mutual Fund (IDF)"] },
  { q: "Q3FY24", period: "October - December 2023", reported: { CAMS: 34.0, KFINTECH: 15.6 }, equityPct: { CAMS: 49.8, KFINTECH: 57 }, industryCr: 4922564, bottomUpCr: { CAMS: 3356843, KFINTECH: 1564136 }, unmappedCr: 1585, unmapped: ["IL&FS Mutual Fund (IDF)"] },
  { q: "Q4FY24", period: "January - March 2024", reported: { CAMS: 37.2, KFINTECH: 17.4 }, equityPct: { CAMS: 51.9, KFINTECH: 58 }, industryCr: 5413114, bottomUpCr: { CAMS: 3676818, KFINTECH: 1734679 }, unmappedCr: 1617, unmapped: ["IL&FS Mutual Fund (IDF)"] },
  { q: "Q1FY25", period: "April - June 2024", reported: { CAMS: 40.3, KFINTECH: 19.1 }, equityPct: { CAMS: 53.3, KFINTECH: 59 }, industryCr: 5896502, bottomUpCr: { CAMS: 3990200, KFINTECH: 1905263 }, unmappedCr: 1040, unmapped: ["IL&FS Mutual Fund (IDF)"] },
  { q: "Q2FY25", period: "July - September 2024", reported: { CAMS: 44.8, KFINTECH: 21.4 }, equityPct: { CAMS: 55.4, KFINTECH: 60 }, industryCr: 6622315, bottomUpCr: { CAMS: 4479610, KFINTECH: 2141642 }, unmappedCr: 1062, unmapped: ["IL&FS Mutual Fund (IDF)"] },
  { q: "Q3FY25", period: "October - December 2024", reported: { CAMS: 46.3, KFINTECH: 22.3 }, equityPct: { CAMS: 55.3, KFINTECH: 59 }, industryCr: 6861691, bottomUpCr: { CAMS: 4628365, KFINTECH: 2232243 }, unmappedCr: 1084, unmapped: ["IL&FS Mutual Fund (IDF)"] },
  { q: "Q4FY25", period: "January - March 2025", reported: { CAMS: 45.6, KFINTECH: 21.9 }, equityPct: { CAMS: 54.4, KFINTECH: 58 }, industryCr: 6742261, bottomUpCr: { CAMS: 4558293, KFINTECH: 2182846 }, unmappedCr: 1122, unmapped: ["Angel One Mutual Fund", "IL&FS Mutual Fund (IDF)"] },
  { q: "Q1FY26", period: "April - June 2025", reported: { CAMS: 48.7, KFINTECH: 23.5 }, equityPct: { CAMS: 54.8, KFINTECH: 58 }, industryCr: 7213747, bottomUpCr: { CAMS: 4870282, KFINTECH: 2342407 }, unmappedCr: 1057, unmapped: ["Angel One Mutual Fund", "IL&FS Mutual Fund (IDF)"] },
  { q: "Q2FY26", period: "July - September 2025", reported: { CAMS: 52.1, KFINTECH: 25.0 }, equityPct: { CAMS: 55.1, KFINTECH: 58 }, industryCr: 7714204, bottomUpCr: { CAMS: 5211539, KFINTECH: 2501426 }, unmappedCr: 1238, unmapped: ["Angel One Mutual Fund", "IL&FS Mutual Fund (IDF)"] },
  { q: "Q3FY26", period: "October - December 2025", reported: { CAMS: 54.7, KFINTECH: 26.4 }, equityPct: { CAMS: 55.6, KFINTECH: 58 }, industryCr: 8100941, bottomUpCr: { CAMS: 5466869, KFINTECH: 2632698 }, unmappedCr: 1374, unmapped: ["Angel One Mutual Fund", "Choice Mutual Fund", "IL&FS Mutual Fund (IDF)"] },
  { q: "Q4FY26", period: "January - March 2026", reported: { CAMS: 55.1, KFINTECH: 26.4 }, equityPct: { CAMS: 55.4, KFINTECH: 57 }, industryCr: 8153966, bottomUpCr: { CAMS: 5514343, KFINTECH: 2638224 }, unmappedCr: 1400, unmapped: ["Angel One Mutual Fund", "Choice Mutual Fund", "IL&FS Mutual Fund (IDF)"] },
  { q: "Q1FY27", period: "April - June 2026", reported: { CAMS: 56.0, KFINTECH: 27.3 }, equityPct: { CAMS: 56.1, KFINTECH: 57 }, industryCr: 8314467, bottomUpCr: { CAMS: 5588256, KFINTECH: 2724633 }, unmappedCr: 1579, unmapped: ["Angel One Mutual Fund", "Choice Mutual Fund", "IL&FS Mutual Fund (IDF)"] },
  { q: "Q2FY27", period: "July - September 2026", reported: { CAMS: 58.4, KFINTECH: 28.8 }, equityPct: { CAMS: 56.8, KFINTECH: 58 }, industryCr: 8721848, bottomUpCr: { CAMS: 5839360, KFINTECH: 2880523 }, unmappedCr: 1965, unmapped: ["Angel One Mutual Fund", "ASK MUTUAL FUND", "Choice Mutual Fund", "IL&FS Mutual Fund (IDF)", "Lakshya Mutual Fund", "Monarch Mutual Fund"] },
];

/** Statements in the MOFSL reports, for cross-checking the computed shares. */
export const MOSL_QUOTES: Record<RtaKey, { q: string; text: string; src: string }[]> = {
  CAMS: [{ q: "Q2FY27", text: "AAUM ₹58.4 lakh Cr, market share maintained at ~67%; equity mix 56.9%", src: "MOFSL CAMS result update, 30-Oct-2026" }],
  KFINTECH: [
    { q: "Q3FY25", text: "Equity MF AAUM ₹13.3 lakh Cr, equity market share 33.4% (33.5% in Q3FY24)", src: "MOSL KFintech result update, 24-Jan-2025" },
    { q: "Q2FY27", text: "MF AAUM ₹28.8 lakh Cr; equity AAUM ~₹16.7 lakh Cr, equity market share 32.8% (33.0% in Q2FY26)", src: "MOFSL KFintech result update, 27-Oct-2026" },
  ],
};

export const AMFI_AAUM_API = "https://www.amfiindia.com/api/average-aum-fundwise";

const QKEY = (q: string) => `${2000 + Number(q.slice(4))}-Q${q[1]}`; // "Q2FY27" -> "2027-Q2" (fy(d)-Q fq(d))
const SHARE_BY_Q = new Map(
  RTA_SHARE.map((r) => {
    const ce = r.reported.CAMS * r.equityPct.CAMS, ke = r.reported.KFINTECH * r.equityPct.KFINTECH;
    return [QKEY(r.q), { tot: (r.reported.CAMS * 1e5) / r.industryCr, eq: ce / (ce + ke) }] as const;
  }),
);
const FIRST_Q = SHARE_BY_Q.get(QKEY(RTA_SHARE[0].q))!, LAST_Q = SHARE_BY_Q.get(QKEY(RTA_SHARE[RTA_SHARE.length - 1].q))!;

/**
 * An RTA's share of industry AUM for a fiscal quarter key "YYYY-Qn" (fiscal year, fiscal quarter).
 * CAMS = CAMS AAUM ÷ AMFI industry; KFintech = 1 − CAMS. Equity bases use the share of the two RTAs' equity AAUM.
 * Before Q1 FY23 the first quarter's share is used; after the latest reported quarter, the latest share.
 */
export function rtaShareFor(company: RtaKey, qKey: string, equity: boolean): number {
  let s = SHARE_BY_Q.get(qKey);
  if (!s) s = qKey < QKEY(RTA_SHARE[0].q) ? FIRST_Q : LAST_Q;
  const cams = equity ? s.eq : s.tot;
  return company === "CAMS" ? cams : 1 - cams;
}

/** A quarter's AAUM and shares in ₹ lakh Cr (reported, or the live quarter-to-date estimate). */
export interface ShareP {
  key: string;
  label: string;
  ind: number;
  cams: number;
  kfin: number;
  share: number; // CAMS %
  bu?: number; // CAMS bottom-up %
  eqShare?: number; // CAMS % of the two RTAs' equity AAUM
  live?: boolean;
}

export interface LiveQuarter {
  p: ShareP;
  asOf: string;
  days: number; // trading days in the quarter so far
  g: number; // dashboard total AUM: quarter-to-date daily average ÷ last reported quarter's daily average
}

/**
 * Live estimate of the current quarter's AAUM from the dashboard's daily industry total AUM (live today in market hours),
 * the same series AUM Summary uses. Industry and each RTA = last reported AAUM × (quarter-to-date average ÷ last reported
 * quarter's average); shares stay at the last reported quarter's (they can't be observed live). KFintech = industry − CAMS.
 */
export function liveQuarter(aum: { d: string; tot: number }[]): LiveQuarter | null {
  if (!aum.length) return null;
  const fyq = (d: string) => {
    const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)) - 1;
    return { fy: m >= 3 ? y + 1 : y, q: Math.floor(((m + 9) % 12) / 3) + 1 };
  };
  const base = RTA_SHARE[RTA_SHARE.length - 1];
  const bFy = 2000 + Number(base.q.slice(4)), bQ = Number(base.q[1]);
  const nFy = bQ === 4 ? bFy + 1 : bFy, nQ = bQ === 4 ? 1 : bQ + 1;
  const asOf = aum[aum.length - 1].d;
  const cur = fyq(asOf);
  if (cur.fy !== nFy || cur.q !== nQ) return null; // only the quarter right after the last reported one
  const inQ = (fy: number, q: number) => aum.filter((r) => { const x = fyq(r.d); return x.fy === fy && x.q === q; });
  const b = inQ(bFy, bQ), c = inQ(nFy, nQ);
  if (b.length < 40 || !c.length) return null;
  const avg = (rs: typeof aum) => rs.reduce((a, r) => a + r.tot, 0) / rs.length;
  const g = avg(c) / avg(b);
  const ind = (base.industryCr / 1e5) * g, cams = base.reported.CAMS * g;
  const ce = base.reported.CAMS * base.equityPct.CAMS, ke = base.reported.KFINTECH * base.equityPct.KFINTECH;
  const yy = String(nFy % 100).padStart(2, "0");
  return {
    p: { key: `Q${nQ}FY${yy}`, label: `Q${nQ} FY ${yy} live`, ind, cams, kfin: ind - cams, share: (cams / ind) * 100, eqShare: (ce / (ce + ke)) * 100, live: true },
    asOf,
    days: c.length,
    g,
  };
}

/** Reported quarters (+ the live one) and financial-year averages, as ShareP rows (oldest first). */
export function sharePeriods(live: LiveQuarter | null): { qtrs: ShareP[]; fys: ShareP[] } {
  const qtrs: ShareP[] = RTA_SHARE.map((r) => {
    const ind = r.industryCr / 1e5, cams = r.reported.CAMS;
    const ce = cams * (r.equityPct.CAMS / 100), ke = r.reported.KFINTECH * (r.equityPct.KFINTECH / 100);
    return {
      key: r.q,
      label: `${r.q.slice(0, 2)} FY ${r.q.slice(4)}`,
      ind,
      cams,
      kfin: ind - cams,
      share: (cams / ind) * 100,
      bu: (r.bottomUpCr.CAMS / r.industryCr) * 100,
      eqShare: (ce / (ce + ke)) * 100,
    };
  });
  if (live) qtrs.push(live.p);
  const by = new Map<string, ShareP[]>();
  for (const q of qtrs) by.set(q.key.slice(4), [...(by.get(q.key.slice(4)) ?? []), q]);
  const fys = [...by.entries()].map(([fy, qs]) => {
    const m = (k: "ind" | "cams") => qs.reduce((a, q) => a + q[k], 0) / qs.length;
    const ind = m("ind"), cams = m("cams"), hasLive = qs.some((q) => q.live);
    return { key: fy, label: `FY ${fy}${qs.length < 4 ? ` YTD${hasLive ? " live" : ""}` : ""}`, ind, cams, kfin: ind - cams, share: (cams / ind) * 100, live: hasLive };
  });
  return { qtrs, fys };
}
