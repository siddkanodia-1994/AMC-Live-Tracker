import { describe, expect, it } from "vitest";
import type { StockCorrelationDefaults } from "./correlation-defaults";
import type { AmcStockCorrelationEntry } from "./correlation-summary";
import { DEFAULT_WHAT_IF_AUM_DAYS } from "./aum-what-if";
import { allRangeLabel, aumHistoryWindow, currentPriceOf, fitHistoryWindow, fromRangeLabel, fromRangeStart, longerThanDataNote, liveFairValueAum, periodShortLabel, predictorStartAum, savedFitView, savedPredictorInput, savedRegressionConfig, whatIfDaysOf } from "./fit-section-inputs";

const ENTRY = {
  slug: "sbi-mutual-fund",
  aumHistory: [100, 110, 120, 130, 140].map((v, i) => ({ date: `2026-11-2${i}`, liveAumCr: v, reportedAumCr: null, reportPeriod: "" })),
  stockPriceSeries: [{ date: "2026-11-24", priceInr: 525.15 }],
} as unknown as AmcStockCorrelationEntry;

describe("savedFitView", () => {
  it("opens on the built-in view with nothing saved", () => {
    expect(savedFitView(undefined)).toEqual({ range: "3y", maDays: 1, aumOnlyAveraging: false, levelsCorrelation: false });
  });
  it("reads the fit* keys, not the shared Stock Correlation ones", () => {
    const d = { range: "1y", maDays: 45, fitRange: "2y", fitMaDays: 10, fitAumOnlyAveraging: true, fitLevelsCorrelation: true } as unknown as StockCorrelationDefaults;
    expect(savedFitView(d)).toEqual({ range: "2y", maDays: 10, aumOnlyAveraging: true, levelsCorrelation: true });
  });
});

describe("Predictor inputs", () => {
  const d = { range: "3y", maDays: 45, extraLagDays: 0, aumInputs: { "sbi-mutual-fund": 450000 } } as unknown as StockCorrelationDefaults;
  it("fits on the shared range / MA / lag", () => {
    expect(savedRegressionConfig(d)).toEqual({ maWindow: 45, extraLagDays: 0, range: "3y" });
  });
  it("defaults the what-if window and reads the typed AUM", () => {
    expect(whatIfDaysOf(d)).toBe(DEFAULT_WHAT_IF_AUM_DAYS);
    expect(savedPredictorInput(ENTRY, d)).toBe(450000);
    expect(predictorStartAum(ENTRY, 0)).toBe(140);
  });
  it("uses live AUM when there is one, else the latest stored day", () => {
    expect(liveFairValueAum(ENTRY, 150)).toBe(150);
    expect(liveFairValueAum(ENTRY, null)).toBe(140);
  });
});

describe("currentPriceOf", () => {
  it("prefers today's live price, then the last close", () => {
    expect(currentPriceOf(ENTRY, 530)).toBe(530);
    expect(currentPriceOf(ENTRY, undefined)).toBe(525.15);
    expect(currentPriceOf(undefined, null)).toBeNull();
  });
});

describe("fitHistoryWindow", () => {
  const e = (aum: string, price: string, last: string) =>
    ({ aumHistory: [{ date: aum, liveAumCr: 1 }], stockPriceSeries: [{ date: price, priceInr: 1 }, { date: last, priceInr: 1 }] }) as unknown as AmcStockCorrelationEntry;
  it("starts on the first day with both AUM and price (HDFC: AUM and price from 2 Jan 2023)", () => {
    const w = fitHistoryWindow(e("2023-01-02", "2023-01-02", "2026-11-30"))!;
    expect({ from: w.from, to: w.to }).toEqual({ from: "2023-01-02", to: "2026-11-30" });
    expect(allRangeLabel(w)).toBe("All · 3.9Y");
  });
  it("starts at listing when the price starts later (SBI listed 21 Jul 2026)", () => {
    const w = fitHistoryWindow(e("2023-01-02", "2026-07-21", "2026-11-30"))!;
    expect(w.from).toBe("2026-07-21");
    expect(allRangeLabel(w)).toBe("All · 0.4Y");
  });
  it("falls back to plain All without data", () => {
    expect(fitHistoryWindow(undefined)).toBeNull();
    expect(allRangeLabel(null)).toBe("All");
  });
});

describe("4Y against the data", () => {
  const w = { from: "2023-01-02", to: "2026-11-30", years: 3.91 };
  it("says so when the period reaches back past the data", () => {
    expect(longerThanDataNote("4y", w)).toBe("Only 3.9Y of data: showing all of it");
  });
  it("stays quiet when the data covers the period, and on All", () => {
    expect(longerThanDataNote("3y", w)).toBeNull();
    expect(longerThanDataNote("all", w)).toBeNull();
    expect(longerThanDataNote("4y", null)).toBeNull();
  });
  it("covers SBI's short history on 1Y too", () => {
    expect(longerThanDataNote("1y", { from: "2026-07-21", to: "2026-11-30", years: 0.36 })).toBe("Only 0.4Y of data: showing all of it");
  });
  it("aumHistoryWindow spans the daily AUM history, whatever the share price", () => {
    const e = { aumHistory: [{ date: "2023-01-02" }, { date: "2026-11-30" }], stockPriceSeries: [{ date: "2026-07-21", priceInr: 1 }] } as unknown as AmcStockCorrelationEntry;
    expect(allRangeLabel(aumHistoryWindow(e))).toBe("All · 3.9Y");
  });
});

describe("From date against each AMC's history", () => {
  const e = (aum: string, price: string, last: string) =>
    ({ aumHistory: [{ date: aum, liveAumCr: 1 }], stockPriceSeries: [{ date: price, priceInr: 1 }, { date: last, priceInr: 1 }] }) as unknown as AmcStockCorrelationEntry;
  const hdfc = fitHistoryWindow(e("2023-01-02", "2023-01-02", "2026-11-30"));
  const icici = fitHistoryWindow(e("2023-01-02", "2025-12-19", "2026-11-30"));
  it("says why the window starts where it does", () => {
    expect(hdfc?.startsAt).toBe("data");
    expect(icici?.startsAt).toBe("listing");
  });
  it("2 Jan 2023: HDFC from the date, ICICI Pru from its listing, each with its years", () => {
    expect(fromRangeLabel("from:2023-01-02", hdfc)).toBe("From 2 Jan 2023 · 3.9Y");
    expect(fromRangeLabel("from:2023-01-02", icici)).toBe("From 19 Dec 2025 · 0.9Y");
    expect(fromRangeStart("from:2023-01-02", icici)).toBe("2025-12-19");
    expect(longerThanDataNote("from:2023-01-02", hdfc)).toBeNull();
    expect(longerThanDataNote("from:2023-01-02", icici)).toBe("Listed 19 Dec 2025, after 2 Jan 2023: starting at listing");
  });
  it("a date before the daily data starts at 2 Jan 2023 and says so", () => {
    expect(fromRangeLabel("from:2020-01-01", hdfc)).toBe("From 2 Jan 2023 · 3.9Y");
    expect(longerThanDataNote("from:2020-01-01", hdfc)).toBe("Data starts 2 Jan 2023: starting there");
  });
  it("a later date keeps it, and sentences use the years", () => {
    expect(fromRangeLabel("from:2024-06-01", hdfc)).toBe("From 1 Jun 2024 · 2.5Y");
    expect(periodShortLabel("from:2024-06-01", hdfc)).toBe("2.5Y");
    expect(periodShortLabel("3y", hdfc)).toBe("3Y");
  });
  it("presets and no window", () => {
    expect(fromRangeLabel("3y", hdfc)).toBe("From date");
    expect(fromRangeLabel("from:2023-01-02", null)).toBe("From 2 Jan 2023");
  });
});
