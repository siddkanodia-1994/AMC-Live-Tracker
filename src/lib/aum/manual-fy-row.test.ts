import { describe, expect, it } from "vitest";
import { EMPTY_MANUAL_FY_ROW, manualFyValue, parseManualFyRow, withManualFyValue, withManualQ4Base } from "./manual-fy-row";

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

  it("keeps the Q4 figures apart from the full-year ones", () => {
    let r = withManualFyValue(EMPTY_MANUAL_FY_ROW, 2028, "hdfc-mutual-fund", 589000);
    r = withManualFyValue(r, 2028, "hdfc-mutual-fund", 620000, "q4");
    expect(manualFyValue(r, 2028, "hdfc-mutual-fund")).toBe(589000);
    expect(manualFyValue(r, 2028, "hdfc-mutual-fund", "q4")).toBe(620000);
    expect(parseManualFyRow(JSON.stringify(r))).toEqual(r);
    r = withManualFyValue(r, 2028, "hdfc-mutual-fund", null, "q4");
    expect(r).toEqual({ fiscalYear: 2028, values: { "2028": { "hdfc-mutual-fund": 589000 } } });
  });

  it("keeps the Q4 row's YoY base, defaulting to the FY projection", () => {
    const r = withManualQ4Base(EMPTY_MANUAL_FY_ROW, "q4");
    expect(r.q4Base).toBe("q4");
    expect(parseManualFyRow(JSON.stringify(r))).toEqual(r);
    expect(withManualQ4Base(r, "fy")).toEqual(EMPTY_MANUAL_FY_ROW);
    expect(parseManualFyRow(JSON.stringify({ fiscalYear: 2028, values: {}, q4Base: "x" }))).toEqual(EMPTY_MANUAL_FY_ROW);
  });
});
