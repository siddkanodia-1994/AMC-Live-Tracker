import { describe, expect, it } from "vitest";
import { equityFlowsByOverviewName, pickScoreWindow } from "./score-flows";
import { AMC_SCORE_SUPABASE_IDS } from "./amc-score";

describe("SCORE gap flows", () => {
  const snaps = ["2026-11-30", "2026-11-15", "2026-10-31", "2026-10-15"];

  it("measures from the report month-end to SCORE's next month-end", () => {
    expect(pickScoreWindow(snaps, "2026-10")).toEqual({ dateFrom: "2026-10-31", dateTo: "2026-11-30", isFullMonth: true });
  });

  it("uses the partial month until the month-end snapshot lands", () => {
    expect(pickScoreWindow(snaps.slice(1), "2026-10")).toEqual({ dateFrom: "2026-10-31", dateTo: "2026-11-15", isFullMonth: false });
  });

  it("returns null without a snapshot on the report month-end or after it", () => {
    expect(pickScoreWindow(["2026-10-15", "2026-11-15"], "2026-10")).toBeNull();
    expect(pickScoreWindow(["2026-10-31"], "2026-10")).toBeNull();
  });

  it("never reaches past the gap month", () => {
    expect(pickScoreWindow(["2026-10-31", "2026-11-30", "2026-12-15"], "2026-10")?.dateTo).toBe("2026-11-30");
  });

  it("sums only mapped AMCs' equity rows with a flow", () => {
    const hdfc = AMC_SCORE_SUPABASE_IDS["HDFC Mutual Fund"];
    const rows = [
      { amc_id: hdfc, parent_category: "equity", net_flow: 1614 },
      { amc_id: hdfc, parent_category: "debt", net_flow: 999 },
      { amc_id: AMC_SCORE_SUPABASE_IDS["UTI Mutual Fund"], parent_category: "equity", net_flow: null },
      { amc_id: "not-mapped", parent_category: "equity", net_flow: 5 },
    ];
    expect([...equityFlowsByOverviewName(rows)]).toEqual([["HDFC Mutual Fund", 1614]]);
  });
});
