import { describe, expect, it } from "vitest";
import { applyFlowToPoints, flowAdjustmentForDate, flowGapStartDate, proratedFlowAdjustment } from "./flow-estimate";

describe("flow estimate", () => {
  it("opens the gap a full month after the report month", () => {
    expect(flowGapStartDate("2026-10")).toBe("2026-12-01");
    expect(flowAdjustmentForDate("2026-11-30", 100, "2026-10")).toBeNull();
    expect(flowAdjustmentForDate("2026-12-01", 100, "2026-10")).toBe(100);
  });

  it("prorates an average by its gap days", () => {
    expect(proratedFlowAdjustment(2943, 6, 46)).toBeCloseTo((2943 * 6) / 46);
    expect(proratedFlowAdjustment(2943, 5, 5)).toBe(2943);
    expect(proratedFlowAdjustment(2943, 0, 46)).toBeNull();
  });

  it("adds the flow only to points inside the gap", () => {
    const pts = [
      { date: "2026-11-30", liveAumCr: 100 },
      { date: "2026-12-01", liveAumCr: 110 },
      { date: "2026-12-02", liveAumCr: 120 },
    ];
    expect(applyFlowToPoints(pts, 10, "2026-10").map((p) => p.liveAumCr)).toEqual([100, 120, 130]);
    expect(applyFlowToPoints(pts, 10, "2026-11")).toBe(pts);
  });
});
