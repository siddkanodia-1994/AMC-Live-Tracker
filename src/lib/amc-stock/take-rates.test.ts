import { describe, expect, it } from "vitest";
import {
  hasNoTakeRates,
  latestTakeRate,
  TAKE_RATE_QUARTERS,
  TAKE_RATES,
  takeRatesInTabOrder,
  takeRateValue,
  TER_EX_GST,
  TER_SEGMENTS,
  terForCheck,
  terVerdict,
} from "./take-rates";

describe("takeRateValue", () => {
  it("reads single values and range midpoints", () => {
    expect(takeRateValue("58")).toBe(58);
    expect(takeRateValue("62-63")).toBe(62.5);
    expect(takeRateValue("30-35")).toBe(32.5);
    expect(takeRateValue(null)).toBeNull();
    expect(takeRateValue("n/a")).toBeNull();
  });
});

describe("latestTakeRate", () => {
  it("uses the latest quarter when disclosed", () => {
    expect(latestTakeRate(["53", "53", "54", "52"])).toMatchObject({ value: 52, quarter: "Q2FY27", carried: false });
  });
  it("carries the last disclosed value", () => {
    expect(latestTakeRate(["60", null, null, null])).toMatchObject({ value: 60, quarter: "Q3FY26", carried: true });
  });
  it("is null when nothing was disclosed", () => {
    expect(latestTakeRate([null, null, null, null])).toBeNull();
    expect(latestTakeRate(undefined)).toBeNull();
  });
});

describe("data", () => {
  it("has one value per quarter in every row", () => {
    for (const a of TAKE_RATES) for (const s of Object.values(a.rows)) expect(s).toHaveLength(TAKE_RATE_QUARTERS.length);
  });
  it("covers the 8 listed AMCs in tab order, Motilal with no split", () => {
    const amcs = takeRatesInTabOrder();
    expect(amcs.map((a) => a.label)).toEqual(["HDFC", "ICICI Pru", "SBI", "Nippon", "ABSL", "UTI", "Canara", "Motilal"]);
    expect(amcs.filter(hasNoTakeRates).map((a) => a.label)).toEqual(["Motilal"]);
  });
});

describe("terVerdict", () => {
  const nippon = TER_EX_GST["nippon-india-mutual-fund"];
  it("flags Nippon silver (30 vs 49) but not gold (60 vs 69)", () => {
    expect(terVerdict("Silver", 30, nippon.Silver)?.flag).toBe(true);
    expect(terVerdict("Gold", 60, nippon.Gold)?.flag).toBe(false);
  });
  it("accepts the usual equity gap and flags a wide one", () => {
    expect(terVerdict("Equity", 52, terForCheck("nippon-india-mutual-fund", "Equity"))?.flag).toBe(false);
    expect(terVerdict("Equity", 40, { bps: 60, basis: "" })?.flag).toBe(true);
    expect(terVerdict("Equity", 66, { bps: 60, basis: "" })?.flag).toBe(true);
  });
  it("skips combined figures and missing TER", () => {
    expect(terVerdict("Gold", 44.5, TER_EX_GST["sbi-mutual-fund"].Gold, true)).toBeNull();
    expect(terVerdict("ETF", 25, undefined)).toBeNull();
  });
});

describe("TER table rows", () => {
  it("has a Hybrid row after Equity and no ETF row", () => {
    expect(TER_SEGMENTS).toEqual(["Equity", "Hybrid", "Debt", "Liquid", "Gold", "Silver"]);
  });
  it("has equity and hybrid, with category AUM, for all 8 AMCs", () => {
    for (const a of takeRatesInTabOrder()) {
      const t = TER_EX_GST[a.slug];
      expect(t.Equity?.aumCr).toBeGreaterThan(0);
      expect(t.Hybrid?.aumCr).toBeGreaterThan(0);
    }
  });
});

describe("terForCheck", () => {
  it("checks stated equity against the AUM-weighted equity + hybrid blend", () => {
    // HDFC: 63 bps on ₹4,48,687 Cr equity, 62 bps on ₹1,69,048 Cr hybrid.
    const blend = terForCheck("hdfc-mutual-fund", "Equity");
    expect(blend?.bps).toBe(62.5);
    expect(blend?.basis).toContain("blend");
  });
  it("passes other rows through and has no TER for ETF", () => {
    expect(terForCheck("hdfc-mutual-fund", "Debt")).toBe(TER_EX_GST["hdfc-mutual-fund"].Debt);
    expect(terForCheck("nippon-india-mutual-fund", "ETF")).toBeUndefined();
  });
});
