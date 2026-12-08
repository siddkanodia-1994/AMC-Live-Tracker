import { describe, expect, it } from "vitest";
import { EMPTY_MANUAL_FY_ROW, manualFyValue, parseManualFyRow, withManualFyValue } from "./manual-fy-row";

describe("manual FY row", () => {
  it("sets and clears values per year", () => {
    let r = withManualFyValue(EMPTY_MANUAL_FY_ROW, 2028, "hdfc-mutual-fund", 540000);
    r = withManualFyValue(r, 2029, "hdfc-mutual-fund", 620000);
    expect(manualFyValue(r, 2028, "hdfc-mutual-fund")).toBe(540000);
    expect(manualFyValue(r, 2029, "hdfc-mutual-fund")).toBe(620000);
    r = withManualFyValue(r, 2029, "hdfc-mutual-fund", null);
    expect(r.values).toEqual({ "2028": { "hdfc-mutual-fund": 540000 } });
  });

  it("parses what it stores and drops junk", () => {
    const r = { fiscalYear: 2029, values: { "2028": { "hdfc-mutual-fund": 540000 } } };
    expect(parseManualFyRow(JSON.stringify(r))).toEqual(r);
    expect(parseManualFyRow("nope")).toEqual(EMPTY_MANUAL_FY_ROW);
    expect(parseManualFyRow(JSON.stringify({ fiscalYear: 1999, values: { "2028": { "Bad Slug": 1, ok: "x" }, x: {} } }))).toEqual(EMPTY_MANUAL_FY_ROW);
  });
});
