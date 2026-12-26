import { describe, expect, it } from "vitest";
import { blendAmc, blendHistory, goldSilverOnOrBefore, type GoldSilverPoint } from "./gold-silver-blend";
import type { AmcLiveAum } from "./types";

const series: GoldSilverPoint[] = [
  { date: "2026-11-27", aumCr: 80 },
  { date: "2026-11-30", aumCr: 90 },
  { date: "2026-12-23", aumCr: 70 },
  { date: "2026-12-24", aumCr: 75 },
];

describe("goldSilverOnOrBefore", () => {
  it("takes the day's value, else the closest earlier one, else 0", () => {
    expect(goldSilverOnOrBefore(series, "2026-11-30")).toBe(90);
    expect(goldSilverOnOrBefore(series, "2026-12-10")).toBe(90);
    expect(goldSilverOnOrBefore(series, "2026-12-31")).toBe(75);
    expect(goldSilverOnOrBefore(series, "2026-11-01")).toBe(0);
    expect(goldSilverOnOrBefore([], "2026-11-01")).toBe(0);
  });
});

describe("blendHistory", () => {
  it("adds the day's value to live and the report month-end's to reported", () => {
    const history = [
      { date: "2025-12-01", liveAumCr: 100, reportedAumCr: null, reportPeriod: "" },
      { date: "2026-12-24", liveAumCr: 300, reportedAumCr: 340, reportPeriod: "2026-11" },
    ];
    expect(blendHistory(history, series)).toEqual([
      { date: "2025-12-01", liveAumCr: 100, reportedAumCr: null, reportPeriod: "" },
      { date: "2026-12-24", liveAumCr: 375, reportedAumCr: 430, reportPeriod: "2026-11" },
    ]);
    expect(history[1].liveAumCr).toBe(300);
  });
});

describe("blendAmc", () => {
  const amc = {
    reportPeriod: "2026-11",
    liveAumCr: 330,
    reportedAumCr: 340,
    flowAdjustedLiveAumCr: 335,
    previousDayLiveAumCr: 300,
    oneDayChangePct: 0.1,
    cashEquivalentCr: 5,
  } as AmcLiveAum;

  it("blends live, reported, previous day and their changes only", () => {
    const { amc: out, liveGoldSilverCr, reportedGoldSilverCr } = blendAmc(amc, series, "2026-12-24", "2026-12-23");
    expect([liveGoldSilverCr, reportedGoldSilverCr]).toEqual([75, 90]);
    expect(out.liveAumCr).toBe(405);
    expect(out.flowAdjustedLiveAumCr).toBe(410);
    expect(out.reportedAumCr).toBe(430);
    expect(out.deltaCr).toBe(-25);
    expect(out.deltaPct).toBeCloseTo(-25 / 430);
    expect(out.previousDayLiveAumCr).toBe(370);
    expect(out.oneDayChangePct).toBeCloseTo(35 / 370);
    expect(out.cashEquivalentCr).toBe(5);
  });

  it("keeps missing previous-day and flow figures missing", () => {
    const out = blendAmc(
      { ...amc, previousDayLiveAumCr: null, oneDayChangePct: null, flowAdjustedLiveAumCr: null },
      series,
      "2026-12-24",
      null
    ).amc;
    expect(out.previousDayLiveAumCr).toBeNull();
    expect(out.oneDayChangePct).toBeNull();
    expect(out.flowAdjustedLiveAumCr).toBeNull();
  });
});
