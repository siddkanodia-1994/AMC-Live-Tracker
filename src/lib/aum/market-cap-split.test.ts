import { describe, expect, it } from "vitest";
import { computeMarketCapSplit, isEquityHolding, sumMarketCapRows, type MarketCapAmcInput } from "./market-cap-split";

const share = (isin: string, mcapClassification: string | null, valueCr: number) => ({
  isin,
  mcapClassification,
  isEquity: true,
  valueCr,
});

function amc(overrides: Partial<MarketCapAmcInput>): MarketCapAmcInput {
  return { amcId: 1, slug: "a", overviewName: "A", equityAumCr: 100, goldSilverCr: null, holdings: [], ...overrides };
}

describe("computeMarketCapSplit", () => {
  it("puts whatever has no cap label in other, so the row adds up to equity AUM", () => {
    const [row] = computeMarketCapSplit([
      amc({
        holdings: [
          share("INE000000001", "Large Cap", 50),
          share("INE000000002", "Mid Cap", 20),
          share("INE000000003", "Small Cap", 15),
          share("US0000000001", null, 5),
        ],
      }),
    ]);
    // 5 of foreign shares plus 10 the holdings list doesn't account for.
    expect(row.valuesCr).toEqual({ large: 50, mid: 20, small: 15, goldSilver: 0, other: 15 });
    expect(row.totalCr).toBe(100);
  });

  it("adds Gold/Silver on top of equity AUM", () => {
    const [row] = computeMarketCapSplit([amc({ goldSilverCr: 25, holdings: [share("INE000000001", "Large Cap", 100)] })]);
    expect(row.totalCr).toBe(125);
    expect(row.valuesCr.goldSilver).toBe(25);
    expect(row.valuesCr.other).toBe(0);
  });

  it("borrows another AMC's label for a blank share, but never for a debt line", () => {
    const [, b] = computeMarketCapSplit([
      amc({ holdings: [share("INE000000001", "Large Cap", 100)] }),
      amc({
        amcId: 2,
        holdings: [
          share("INE000000001", null, 60),
          { isin: "INE000000001", mcapClassification: null, isEquity: false, valueCr: 40 },
        ],
      }),
    ]);
    expect(b.valuesCr.large).toBe(60);
    expect(b.valuesCr.other).toBe(40);
  });
});

describe("sumMarketCapRows", () => {
  it("weights by AUM rather than averaging percentages", () => {
    const rows = computeMarketCapSplit([
      amc({ equityAumCr: 300, holdings: [share("INE000000001", "Large Cap", 300)] }),
      amc({ amcId: 2, equityAumCr: 100, holdings: [share("INE000000002", "Small Cap", 100)] }),
    ]);
    const total = sumMarketCapRows(rows);
    expect(total.valuesCr.large / total.totalCr).toBe(0.75);
  });
});

describe("isEquityHolding", () => {
  it("needs a priceable row with a real ISIN", () => {
    expect(isEquityHolding(true, "INE002A01018")).toBe(true);
    expect(isEquityHolding(false, "INE002A01018")).toBe(false);
    expect(isEquityHolding(true, null)).toBe(false);
  });
});
