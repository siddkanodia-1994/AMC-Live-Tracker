// Take rate (yield on QAAUM, bps, annualised) by fund category for the 8
// listed AMCs, as management stated it on concalls / in presentations, plus
// a cross-check against the funds' own expense ratios (TER ex-GST).
//
// Display only: nothing here feeds PAT or the Valuation Model.
//
// Updating each quarter: after the listed AMCs report, add the new quarter
// to TAKE_RATE_QUARTERS (drop the oldest so 4 remain), add one value per row
// for every AMC (null when not disclosed), and refresh TER_EX_GST. The
// summary picks the latest disclosed value per cell on its own.
import { LISTED_AMC_TABS } from "./listed-amc-tabs";

export const TAKE_RATE_QUARTERS = ["Q3FY26", "Q4FY26", "Q1FY27", "Q2FY27"] as const;
export const TER_AS_OF = "Dec 2026";

/** The management table's rows; the "+" extras follow the core segments. */
export const CORE_SEGMENTS = ["Equity", "Debt", "Liquid", "ETF", "Gold", "Silver"] as const;
/** The TER table's rows: Equity is pure equity, hybrid has its own row, no ETF row. */
export const TER_SEGMENTS = ["Equity", "Hybrid", "Debt", "Liquid", "Gold", "Silver"] as const;
export const EXTRA_SEGMENTS = ["Active equity", "Passive", "Arbitrage", "Cash & arbitrage"] as const;
export type CoreSegment = (typeof CORE_SEGMENTS)[number];
export type ExtraSegment = (typeof EXTRA_SEGMENTS)[number];
export type TerSegment = (typeof TER_SEGMENTS)[number];
export type Segment = CoreSegment | ExtraSegment;

/** One value per quarter, oldest first: "58", a range "62-63", or null (not disclosed). */
type Series = (string | null)[];

export type AmcTakeRates = {
  slug: string;
  /** The label in the tables (Canara Robeco shortens to Canara). */
  label: string;
  rows: Partial<Record<Segment, Series>>;
  /** Per-segment remark shown on hover (e.g. a combined figure). */
  remarks?: Partial<Record<Segment, string>>;
  note?: string;
};

const n = null;

export const TAKE_RATES: AmcTakeRates[] = [
  {
    slug: "hdfc-mutual-fund",
    label: "HDFC",
    rows: {
      Equity: ["56-57", "56", "58", "58"],
      Debt: ["27-28", "28", "28", "28-29"],
      Liquid: ["12-13", "13", "13", "13"],
      "Active equity": [n, "60-61", "61", "61"],
    },
  },
  {
    slug: "icici-prudential-mutual-fund",
    label: "ICICI Pru",
    rows: {
      Equity: ["67", "67", "66", "67"],
      Debt: ["32", "32", "32", "32"],
      Liquid: ["12", "12", "12", "12"],
      Passive: ["9", "10", "12", "12"],
      Arbitrage: ["30", "30", "30", "29"],
    },
    note: "ICICI Pru states cumulative margins (9M, FY, H1), not quarter-only figures.",
  },
  {
    slug: "sbi-mutual-fund",
    label: "SBI",
    rows: {
      Equity: [n, n, "62", "62-63"],
      Debt: [n, n, n, "30-35"],
      Liquid: [n, n, "11", "11-12"],
      Gold: [n, n, "44-45", n],
      Silver: [n, n, "44-45", n],
      Arbitrage: [n, n, "30", n],
    },
    remarks: {
      Gold: "One combined gold + silver figure.",
      Silver: "One combined gold + silver figure.",
    },
    note: "Q2FY27 is from a call summary only. Gold and silver are one combined figure.",
  },
  {
    slug: "nippon-india-mutual-fund",
    label: "Nippon",
    rows: {
      Equity: ["53", "53", "54", "52"],
      Debt: ["25", "25", "25", "25"],
      Liquid: [n, "11-12", "12", "12"],
      ETF: ["20", "25", "25", "25"],
      Gold: ["60", n, n, n],
      Silver: ["30", n, n, n],
    },
    note: "ETF includes the gold and silver ETFs; gold (~60) and silver (~30) were split out on the Q3FY26 call only.",
  },
  {
    slug: "aditya-birla-sun-life-mutual-fund",
    label: "ABSL",
    rows: {
      Equity: ["64-65", "62-63", "63-64", "63-64"],
      Debt: ["24", "24-25", "24-25", "24-25"],
      Liquid: ["13", "12-13", "12-13", "12-13"],
      ETF: [n, "6", "8", "8"],
    },
  },
  {
    slug: "uti-mutual-fund",
    label: "UTI",
    rows: {
      Equity: [n, "75", "72-73", "73-74"],
      Debt: [n, "18-19", "20", "20-21"],
      Passive: [n, "8", "8", "8"],
      "Cash & arbitrage": [n, "10", "12", "11"],
    },
    note: "UTI equity is equity + hybrid; Q3FY26 gave no category split.",
  },
  {
    slug: "canara-robeco-mutual-fund",
    label: "Canara",
    rows: {
      Equity: ["35-36", "37", "39-40", "40"],
      Debt: ["28-29", "30", "28-29", "28"],
      Liquid: ["2-3", "3", "2-3", "2"],
    },
    remarks: { Liquid: "Includes overnight funds." },
    note: "Liquid includes overnight. No passive funds.",
  },
  {
    slug: "motilal-oswal-mutual-fund",
    label: "Motilal",
    rows: {},
    note: "Motilal Oswal (MOFSL) gives no take rate by category on its calls.",
  },
];

// ── TER ex-GST: what the funds themselves charge ───────────────────────────
// Equity / Hybrid: AMFI's TER disclosure (Nov 2026), direct-plan base
// expense ratio (BER: the AMC's fee, before GST and trading costs), weighted
// by AMFI scheme AAUM (Jul–Sep 2026) over each AMC's largest funds up to ~80%
// of the category's AAUM. Equity is active equity only (SEBI "Equity
// Scheme" categories: no hybrid, index funds or ETFs); Hybrid is every SEBI
// hybrid category, arbitrage included. aumCr is the whole category's AAUM,
// used to blend the two for the equity take-rate check.
// Debt / Liquid: AUM-weighted direct-plan TER of each AMC's largest funds in
// the category, ÷ 1.18 to take GST out. Gold / Silver: the ETF's base TER
// (SEBI 2026 rules: published without GST). Direct plans carry no
// distributor commission, so this is close to the AMC's fee ceiling.

export type TerCell = { bps: number; basis: string; aumCr?: number };

export const TER_EX_GST: Record<string, Partial<Record<TerSegment, TerCell>>> = {
  "hdfc-mutual-fund": {
    Equity: { bps: 63, aumCr: 448687, basis: "AUM-weighted direct BER 0.63% across the 7 largest active equity funds (₹3,75,480 Cr, 84% of ₹4,48,687 Cr equity AAUM)" },
    Hybrid: { bps: 62, aumCr: 169048, basis: "AUM-weighted direct BER 0.62% across 3 hybrid funds: Balanced Advantage, Arbitrage, Aggressive Hybrid (₹1,54,165 Cr, 91% of ₹1,69,048 Cr hybrid AAUM)" },
    Debt: { bps: 27, basis: "AUM-weighted direct TER 0.32% across corporate bond, short duration, money market, banking & PSU (₹77,331 Cr)" },
    Liquid: { bps: 16, basis: "AUM-weighted direct TER 0.19% across liquid + overnight (₹86,221 Cr)" },
    Gold: { bps: 59, basis: "HDFC Gold ETF base TER 0.59%" },
    Silver: { bps: 42, basis: "HDFC Silver ETF base TER 0.42%" },
  },
  "icici-prudential-mutual-fund": {
    Equity: { bps: 73, aumCr: 425059, basis: "AUM-weighted direct BER 0.73% across the 13 largest active equity funds (₹3,44,393 Cr, 81% of ₹4,25,059 Cr equity AAUM)" },
    Hybrid: { bps: 61.5, aumCr: 266955, basis: "AUM-weighted direct BER 0.61% across 4 hybrid funds: Multi Asset, Balanced Advantage, Aggressive Hybrid, Arbitrage (₹2,47,546 Cr, 93% of ₹2,66,955 Cr hybrid AAUM)" },
    Debt: { bps: 28, basis: "AUM-weighted direct TER 0.33% across corporate bond, short duration, money market, banking & PSU (₹89,110 Cr)" },
    Liquid: { bps: 15.5, basis: "AUM-weighted direct TER 0.18% across liquid + overnight (₹78,729 Cr)" },
    Gold: { bps: 50, basis: "ICICI Pru Gold ETF base TER 0.50%" },
    Silver: { bps: 34, basis: "ICICI Pru Silver ETF base TER 0.34%" },
  },
  "sbi-mutual-fund": {
    Equity: { bps: 66, aumCr: 420637, basis: "AUM-weighted direct BER 0.66% across the 9 largest active equity funds (₹3,38,605 Cr, 80% of ₹4,20,637 Cr equity AAUM)" },
    Hybrid: { bps: 52, aumCr: 213318, basis: "AUM-weighted direct BER 0.52% across 3 hybrid funds: Aggressive Hybrid, Arbitrage, Balanced Advantage (₹1,76,364 Cr, 83% of ₹2,13,318 Cr hybrid AAUM)" },
    Debt: { bps: 28, basis: "AUM-weighted direct TER 0.33% across corporate bond, short duration, money market, banking & PSU (₹66,812 Cr)" },
    Liquid: { bps: 15, basis: "AUM-weighted direct TER 0.18% across liquid + overnight (₹1,16,466 Cr)" },
    Gold: { bps: 65, basis: "SBI Gold ETF TER 0.65% (source may include GST)" },
    Silver: { bps: 35, basis: "SBI Silver ETF base TER 0.35%" },
  },
  "nippon-india-mutual-fund": {
    Equity: { bps: 56.5, aumCr: 324726, basis: "AUM-weighted direct BER 0.57% across the 6 largest active equity funds (₹2,65,590 Cr, 82% of ₹3,24,726 Cr equity AAUM)" },
    Hybrid: { bps: 36.5, aumCr: 50269, basis: "AUM-weighted direct BER 0.37% across 3 hybrid funds: Multi Asset, Arbitrage, Balanced Advantage (₹44,467 Cr, 88% of ₹50,269 Cr hybrid AAUM)" },
    Debt: { bps: 25, basis: "AUM-weighted direct TER 0.30% across corporate bond, short duration, money market, banking & PSU (₹41,053 Cr)" },
    Liquid: { bps: 16, basis: "AUM-weighted direct TER 0.19% across liquid + overnight (₹51,296 Cr)" },
    Gold: { bps: 69, basis: "Nippon India ETF Gold BeES base TER 0.69%" },
    Silver: { bps: 49, basis: "Nippon India Silver ETF base TER 0.49% (≈0.58–0.60% with GST)" },
  },
  "aditya-birla-sun-life-mutual-fund": {
    Equity: { bps: 76, aumCr: 150094, basis: "AUM-weighted direct BER 0.76% across the 11 largest active equity funds (₹1,24,903 Cr, 83% of ₹1,50,094 Cr equity AAUM)" },
    Hybrid: { bps: 38, aumCr: 54142, basis: "AUM-weighted direct BER 0.38% across 3 hybrid funds: Arbitrage, Balanced Advantage, Multi Asset (₹44,376 Cr, 82% of ₹54,142 Cr hybrid AAUM)" },
    Debt: { bps: 25, basis: "AUM-weighted direct TER 0.30% across corporate bond, short duration, money market, banking & PSU (₹67,107 Cr)" },
    Liquid: { bps: 16, basis: "AUM-weighted direct TER 0.19% across liquid + overnight (₹85,490 Cr)" },
    Gold: { bps: 37, basis: "ABSL Gold ETF base TER 0.37%" },
    Silver: { bps: 30, basis: "ABSL Silver ETF base TER 0.30%" },
  },
  "uti-mutual-fund": {
    Equity: { bps: 91, aumCr: 96241, basis: "AUM-weighted direct BER 0.91% across the 8 largest active equity funds (₹77,458 Cr, 80% of ₹96,241 Cr equity AAUM)" },
    Hybrid: { bps: 62.5, aumCr: 35548, basis: "AUM-weighted direct BER 0.62% across 4 hybrid funds: Arbitrage, Multi Asset, Aggressive Hybrid, ULIP (₹30,007 Cr, 84% of ₹35,548 Cr hybrid AAUM)" },
    Debt: { bps: 19, basis: "AUM-weighted direct TER 0.22% across corporate bond, short duration, money market, banking & PSU (₹24,511 Cr)" },
    Liquid: { bps: 11.5, basis: "AUM-weighted direct TER 0.14% across liquid + overnight (₹40,959 Cr)" },
    Gold: { bps: 44, basis: "UTI Gold ETF base TER 0.44%" },
    Silver: { bps: 50, basis: "UTI Silver ETF base TER 0.50%" },
  },
  "canara-robeco-mutual-fund": {
    Equity: { bps: 49.5, aumCr: 99458, basis: "AUM-weighted direct BER 0.50% across the 6 largest active equity funds (₹84,972 Cr, 85% of ₹99,458 Cr equity AAUM)" },
    Hybrid: { bps: 54, aumCr: 14594, basis: "AUM-weighted direct BER 0.54% across 2 hybrid funds: Aggressive Hybrid, Multi Asset (₹12,651 Cr, 87% of ₹14,594 Cr hybrid AAUM)" },
    Debt: { bps: 31, basis: "Canara Robeco Short Duration direct TER 0.37% (one small fund, indicative)" },
    Liquid: { bps: 6, basis: "Canara Robeco Liquid direct TER 0.07% (₹6,652 Cr)" },
  },
  "motilal-oswal-mutual-fund": {
    Equity: { bps: 64, aumCr: 103523, basis: "AUM-weighted direct BER 0.64% across the 5 largest active equity funds (₹86,765 Cr, 84% of ₹1,03,523 Cr equity AAUM)" },
    Hybrid: { bps: 9, aumCr: 4050, basis: "AUM-weighted direct BER 0.09% across 1 hybrid fund: Arbitrage (₹3,319 Cr, 82% of ₹4,050 Cr hybrid AAUM)" },
    Gold: { bps: 50, basis: "Motilal Oswal Gold ETF base TER 0.50%" },
    Silver: { bps: 50, basis: "Motilal Oswal Silver ETF base TER 0.50%" },
  },
};

export const TER_SOURCES =
  "AMFI TER disclosure and scheme-wise AAUM (equity, hybrid); Sharpely category pages, Value Research, Groww, Goldenpi (debt, liquid, gold, silver)";

// ── Maths ──────────────────────────────────────────────────────────────────

/** "58" → 58; "62-63" → 62.5 (midpoint); null / unparseable → null. */
export function takeRateValue(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const parts = raw.split(/[-–]/).map((s) => Number(s.trim()));
  if (parts.length === 0 || parts.length > 2 || parts.some((v) => !Number.isFinite(v))) return null;
  return parts.length === 2 ? (parts[0] + parts[1]) / 2 : parts[0];
}

export type SummaryCell = {
  value: number;
  raw: string;
  quarter: string;
  /** True when the latest quarter is blank and an older value is carried. */
  carried: boolean;
};

/** The latest disclosed value in a series, carried forward if the latest quarter is blank. */
export function latestTakeRate(series: Series | undefined): SummaryCell | null {
  if (!series) return null;
  for (let i = series.length - 1; i >= 0; i--) {
    const value = takeRateValue(series[i]);
    if (value !== null) {
      return { value, raw: series[i] as string, quarter: TAKE_RATE_QUARTERS[i], carried: i !== series.length - 1 };
    }
  }
  return null;
}

/** Shows 62.5 as "62.5" and 58 as "58". */
export function formatBps(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

export type TerVerdict = { gap: number; flag: boolean; text: string };

// Equity: checked against the equity + hybrid blend of base expense ratios
// (terForCheck). The AMC's book also holds cheaper index / ETF money and
// regular plans pay part of the fee away as commission, so the stated take
// rate normally sits 0–12 bps under the blend. Elsewhere the two should be close.
const EQUITY_FLAG_GAP = 12;
const EQUITY_FLAG_ABOVE = 3;
const OTHER_FLAG_GAP = 15;

/** How a stated take rate compares with the funds' TER ex-GST. Null when either is missing or the figure is a combined one. */
export function terVerdict(segment: Segment, stated: number, ter: TerCell | undefined, combined = false): TerVerdict | null {
  if (!ter || combined) return null;
  const gap = Math.round((ter.bps - stated) * 10) / 10;
  if (segment === "Equity") {
    const flag = gap > EQUITY_FLAG_GAP || gap < -EQUITY_FLAG_ABOVE;
    return {
      gap,
      flag,
      text: flag
        ? `Stated is ${formatBps(Math.abs(gap))} bps ${gap < 0 ? "above" : "below"} the fund TER, outside the usual 0–12 bps below. Review.`
        : `Stated is ${formatBps(Math.abs(gap))} bps ${gap < 0 ? "above" : "below"} the fund TER (passive mix, commission on regular plans). Consistent.`,
    };
  }
  const flag = Math.abs(gap) > OTHER_FLAG_GAP;
  return {
    gap,
    flag,
    text: flag
      ? `Stated is ${formatBps(Math.abs(gap))} bps ${gap < 0 ? "above" : "below"} the fund TER. Review.`
      : `Within ${formatBps(Math.abs(gap))} bps of the fund TER. Consistent.`,
  };
}

/**
 * The TER a stated take rate is checked against. Managements quote equity
 * including hybrid, so the Equity check uses an AUM-weighted blend of the
 * pure Equity and Hybrid TER rows. No TER exists for the ETF row.
 */
export function terForCheck(slug: string, seg: CoreSegment): TerCell | undefined {
  const cells = TER_EX_GST[slug];
  if (!cells || seg === "ETF") return undefined;
  if (seg !== "Equity") return cells[seg];
  const eq = cells.Equity;
  const hy = cells.Hybrid;
  if (!eq || !hy || !eq.aumCr || !hy.aumCr) return eq;
  const bps = Math.round(((eq.bps * eq.aumCr + hy.bps * hy.aumCr) / (eq.aumCr + hy.aumCr)) * 2) / 2;
  return {
    bps,
    aumCr: eq.aumCr + hy.aumCr,
    basis: `equity + hybrid blend, weighted by AUM (pure equity ${formatBps(eq.bps)} bps on ${formatCr(eq.aumCr)}, hybrid ${formatBps(hy.bps)} bps on ${formatCr(hy.aumCr)}), as the stated equity figure includes hybrid`,
  };
}

/** 508817 → "₹5,08,817 Cr". */
export function formatCr(v: number): string {
  return `₹${Math.round(v).toLocaleString("en-IN")} Cr`;
}

/** The 8 AMCs in the dashboard's tab order. */
export function takeRatesInTabOrder(): AmcTakeRates[] {
  const bySlug = new Map(TAKE_RATES.map((a) => [a.slug, a]));
  return LISTED_AMC_TABS.map((t) => bySlug.get(t.slug)).filter((a): a is AmcTakeRates => a !== undefined);
}

/** An AMC with no category take rate at all (collapsed in the management table). */
export function hasNoTakeRates(a: AmcTakeRates): boolean {
  return Object.values(a.rows).every((s) => !s || s.every((v) => takeRateValue(v) === null));
}
