import { ISIN_FORMAT } from "../excel/instrument-classification";

// Client-safe (no DB import): turns one report period's holdings into each
// AMC's large/mid/small-cap split. Loading is in market-cap-split-data.ts.

export const MARKET_CAP_BUCKETS = ["large", "mid", "small", "goldSilver", "other"] as const;
export type MarketCapBucket = (typeof MARKET_CAP_BUCKETS)[number];
export type MarketCapValues = Record<MarketCapBucket, number>;

export interface MarketCapHolding {
  isin: string | null;
  mcapClassification: string | null;
  // False for debt, cash, repo and derivative lines. Those can carry a
  // listed company's name, so they must never pick up its cap label.
  isEquity: boolean;
  valueCr: number;
}

export interface MarketCapAmcInput {
  amcId: number;
  slug: string;
  overviewName: string;
  // The equity AUM the split has to add up to, before Gold/Silver.
  equityAumCr: number;
  // null = the header's "Incl. Gold/Silver AUM" doesn't cover this AMC.
  goldSilverCr: number | null;
  holdings: MarketCapHolding[];
}

export interface MarketCapSplitRow {
  amcId: number;
  slug: string;
  overviewName: string;
  totalCr: number;
  valuesCr: MarketCapValues;
}

export interface MarketCapSplitResult {
  // null = live prices; otherwise the month-end being shown.
  period: string | null;
  // The month the holdings come from (the latest import in live mode).
  holdingsPeriod: string;
  priceAsOfDate: string;
  availableReportPeriods: string[];
  rows: MarketCapSplitRow[];
}

const BUCKET_BY_LABEL: Record<string, MarketCapBucket> = {
  "large cap": "large",
  "mid cap": "mid",
  "small cap": "small",
};

function bucketForLabel(label: string | null | undefined): MarketCapBucket | undefined {
  return label ? BUCKET_BY_LABEL[label.trim().toLowerCase()] : undefined;
}

/** An Indian or foreign share, as opposed to a debt/cash line with no usable ISIN. */
export function isEquityHolding(isPriceable: boolean, isin: string | null): boolean {
  return isPriceable && isin !== null && ISIN_FORMAT.test(isin);
}

/**
 * Large/mid/small come from the workbook's own label. The workbook sometimes
 * leaves one AMC's row blank for a stock it labels everywhere else, so a
 * blank equity row borrows the label other AMCs have for the same ISIN.
 *
 * "Other" is whatever is left of the AMC's equity AUM: cash, debt, foreign
 * shares, REITs and new listings with no label yet. Taking it as the
 * remainder means every row adds up to the AMC's own equity AUM.
 */
export function computeMarketCapSplit(amcs: MarketCapAmcInput[]): MarketCapSplitRow[] {
  const labelByIsin = new Map<string, string>();
  for (const amc of amcs) {
    for (const h of amc.holdings) {
      if (h.isEquity && h.isin && bucketForLabel(h.mcapClassification)) labelByIsin.set(h.isin, h.mcapClassification!);
    }
  }

  return amcs.map((amc) => {
    const valuesCr: MarketCapValues = { large: 0, mid: 0, small: 0, goldSilver: amc.goldSilverCr ?? 0, other: 0 };
    for (const h of amc.holdings) {
      const borrowed = h.isEquity && h.isin ? labelByIsin.get(h.isin) : undefined;
      const bucket = bucketForLabel(h.mcapClassification) ?? bucketForLabel(borrowed);
      if (bucket) valuesCr[bucket] += h.valueCr;
    }
    valuesCr.other = amc.equityAumCr - valuesCr.large - valuesCr.mid - valuesCr.small;
    return {
      amcId: amc.amcId,
      slug: amc.slug,
      overviewName: amc.overviewName,
      totalCr: amc.equityAumCr + valuesCr.goldSilver,
      valuesCr,
    };
  });
}

/** AUM-weighted total of the given rows. */
export function sumMarketCapRows(rows: MarketCapSplitRow[]): { totalCr: number; valuesCr: MarketCapValues } {
  const valuesCr: MarketCapValues = { large: 0, mid: 0, small: 0, goldSilver: 0, other: 0 };
  let totalCr = 0;
  for (const row of rows) {
    totalCr += row.totalCr;
    for (const bucket of MARKET_CAP_BUCKETS) valuesCr[bucket] += row.valuesCr[bucket];
  }
  return { totalCr, valuesCr };
}
