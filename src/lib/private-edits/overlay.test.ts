import { describe, expect, it } from "vitest";
import type { AmcAnalyticsInputs } from "@/lib/aum/amc-analytics-inputs";
import {
  countPrivateEdits,
  EMPTY_PRIVATE_EDITS,
  isPrivateCell,
  overlayInputs,
  overlayManualFy,
  overlayPeOverrides,
  overlaySipPct,
  overlayTargetFy,
  parsePrivateEdits,
  withEstimate,
  withInput,
  withManualFy,
  withManualFyYear,
  withManualQ4,
  withManualQ4BaseEdit,
  withoutCell,
  withPe,
  withSipPct,
  withTargetFy,
} from "./overlay";

const inputs = {
  amcId: 7,
  slug: "hdfc-mutual-fund",
  manual: { noOfSharesCr: 21.4, patFy28eCr: 3000, revenueFy28eCr: 4500, targetPeBase: null },
  estimates: { 2029: { patCr: 3500, revenueCr: 5200 } },
} as unknown as AmcAnalyticsInputs;

describe("private edits overlay", () => {
  it("leaves the owner's values alone with no edits", () => {
    expect(overlayInputs(inputs, EMPTY_PRIVATE_EDITS)).toBe(inputs);
    expect(overlayPeOverrides({}, EMPTY_PRIVATE_EDITS)).toEqual({});
    expect(overlayTargetFy(2028, EMPTY_PRIVATE_EDITS)).toBe(2028);
    expect(countPrivateEdits(EMPTY_PRIVATE_EDITS)).toBe(0);
  });

  it("lays a visitor's cells over the owner's, including a cleared cell", () => {
    let e = withInput(EMPTY_PRIVATE_EDITS, 7, "noOfSharesCr", 22);
    e = withInput(e, 7, "patFy28eCr", null);
    const out = overlayInputs(inputs, e);
    expect(out.manual.noOfSharesCr).toBe(22);
    expect(out.manual.patFy28eCr).toBeNull();
    expect(out.manual.revenueFy28eCr).toBe(4500);
    expect(inputs.manual.noOfSharesCr).toBe(21.4);
    // Another AMC's inputs are untouched.
    expect(overlayInputs({ ...inputs, amcId: 8 }, e).manual.noOfSharesCr).toBe(21.4);
  });

  it("puts FY26–FY28 estimates on the inputs and later years in estimates, as the server does", () => {
    let e = withEstimate(EMPTY_PRIVATE_EDITS, 7, 2028, "pat", 3100);
    e = withEstimate(e, 7, 2029, "revenue", 6000);
    const out = overlayInputs(inputs, e);
    expect(out.manual.patFy28eCr).toBe(3100);
    expect(out.estimates[2029]).toEqual({ patCr: 3500, revenueCr: 6000 });
    expect(isPrivateCell(e, { kind: "estimate", amcId: 7, fy: 2028, estimate: "pat" })).toBe(true);
    expect(isPrivateCell(e, { kind: "input", amcId: 7, field: "patFy28eCr" })).toBe(true);
    expect(isPrivateCell(e, { kind: "estimate", amcId: 7, fy: 2029, estimate: "pat" })).toBe(false);
    expect(countPrivateEdits(e)).toBe(2);
  });

  it("overlays PE overrides, target year and SIP % cells", () => {
    let e = withPe(EMPTY_PRIVATE_EDITS, "hdfc-mutual-fund", "base", 40);
    e = withTargetFy(e, 2030);
    e = withSipPct(e, 7, "2026-3", 0.094);
    expect(overlayPeOverrides({ "hdfc-mutual-fund": { bear: 30, base: 35, bull: 45 } }, e)["hdfc-mutual-fund"]).toEqual({ bear: 30, base: 40, bull: 45 });
    expect(overlayPeOverrides({}, e)["hdfc-mutual-fund"]).toEqual({ bear: null, base: 40, bull: null });
    expect(overlayTargetFy(2028, e)).toBe(2030);
    const [a] = overlaySipPct([{ amcId: 7, quarters: { "2026-3": { sipCr: 100, sipEqAumPct: 0.08 } } }], e);
    expect(a.quarters["2026-3"]).toEqual({ sipCr: 100, sipEqAumPct: 0.094 });
    expect(countPrivateEdits(e)).toBe(3);
  });

  it("resets one cell back to the owner's value and tidies empty groups", () => {
    let e = withInput(EMPTY_PRIVATE_EDITS, 7, "noOfSharesCr", 22);
    e = withEstimate(e, 7, 2029, "pat", 1);
    e = withPe(e, "x", "bull", 50);
    e = withTargetFy(e, 2030);
    e = withSipPct(e, 7, "2026-3", 0.1);
    e = withoutCell(e, { kind: "input", amcId: 7, field: "noOfSharesCr" });
    e = withoutCell(e, { kind: "estimate", amcId: 7, fy: 2029, estimate: "pat" });
    e = withoutCell(e, { kind: "pe", slug: "x", scenario: "bull" });
    e = withoutCell(e, { kind: "targetFy" });
    e = withoutCell(e, { kind: "sipPct", amcId: 7, quarterKey: "2026-3" });
    expect(e).toEqual(EMPTY_PRIVATE_EDITS);
  });

  it("survives anything stored in localStorage", () => {
    expect(parsePrivateEdits(null)).toEqual(EMPTY_PRIVATE_EDITS);
    expect(parsePrivateEdits("not json")).toEqual(EMPTY_PRIVATE_EDITS);
    expect(parsePrivateEdits(JSON.stringify({ v: 2 }))).toEqual(EMPTY_PRIVATE_EDITS);
    const e = withTargetFy(withInput(EMPTY_PRIVATE_EDITS, 7, "noOfSharesCr", 22), 2030);
    expect(parsePrivateEdits(JSON.stringify(e))).toEqual(e);
    expect(parsePrivateEdits(JSON.stringify({ v: 1, inputs: [1], targetFy: "x" }))).toEqual(EMPTY_PRIVATE_EDITS);
  });

  it("lays the manual FY row's year and values over the owner's, and resets them", () => {
    const owner = { fiscalYear: 2028, values: { "2028": { "hdfc-mutual-fund": 500000, sbi: 90000 } } };
    expect(overlayManualFy(owner, EMPTY_PRIVATE_EDITS)).toBe(owner);
    let e = withManualFy(EMPTY_PRIVATE_EDITS, 2028, "hdfc-mutual-fund", 540000);
    e = withManualFy(e, 2028, "sbi", null);
    e = withManualFyYear(e, 2029);
    const o = overlayManualFy(owner, e);
    expect(o.fiscalYear).toBe(2029);
    expect(o.values["2028"]).toEqual({ "hdfc-mutual-fund": 540000 });
    expect(countPrivateEdits(e)).toBe(3);
    expect(isPrivateCell(e, { kind: "manualFy", fiscalYear: 2028, slug: "sbi" })).toBe(true);
    expect(parsePrivateEdits(JSON.stringify(e))).toEqual(e);
    e = withoutCell(e, { kind: "manualFy", fiscalYear: 2028, slug: "sbi" });
    e = withoutCell(e, { kind: "manualFy", fiscalYear: 2028, slug: "hdfc-mutual-fund" });
    e = withoutCell(e, { kind: "manualFyYear" });
    expect(e).toEqual(EMPTY_PRIVATE_EDITS);
  });

  it("lays a visitor's Q4 figure over the owner's and resets it", () => {
    const owner = { fiscalYear: 2028, values: {}, q4Values: { "2028": { sbi: 90000 } } };
    let e = withManualQ4(EMPTY_PRIVATE_EDITS, 2028, "sbi", 95000);
    expect(overlayManualFy(owner, e).q4Values).toEqual({ "2028": { sbi: 95000 } });
    expect(countPrivateEdits(e)).toBe(1);
    expect(isPrivateCell(e, { kind: "manualQ4", fiscalYear: 2028, slug: "sbi" })).toBe(true);
    expect(parsePrivateEdits(JSON.stringify(e))).toEqual(e);
    e = withoutCell(e, { kind: "manualQ4", fiscalYear: 2028, slug: "sbi" });
    expect(e).toEqual(EMPTY_PRIVATE_EDITS);
  });

  it("lays a visitor's Q4 YoY base over the owner's and resets it", () => {
    const owner = { fiscalYear: 2028, values: {} };
    let e = withManualQ4BaseEdit(EMPTY_PRIVATE_EDITS, "q4");
    expect(overlayManualFy(owner, e).q4Base).toBe("q4");
    expect(countPrivateEdits(e)).toBe(1);
    expect(isPrivateCell(e, { kind: "manualQ4Base" })).toBe(true);
    expect(parsePrivateEdits(JSON.stringify(e))).toEqual(e);
    e = withoutCell(e, { kind: "manualQ4Base" });
    expect(e).toEqual(EMPTY_PRIVATE_EDITS);
  });
});
