import { describe, expect, it } from "vitest";
import { isBestFitBasis, isBestFitSdPct, parseBestFitBasis, sanitizeBestFitSdPctByAmc } from "./valuation-settings";

const SLUGS = new Set(["hdfc-mutual-fund", "uti-mutual-fund"]);

describe("Best fit basis (2026-12-03)", () => {
  it("reads the old \"aumPct\" as Best fit model, so a saved or posted old value keeps working", () => {
    expect(parseBestFitBasis("aumPct")).toBe("bestFitModel");
    expect(parseBestFitBasis("bestFitModel")).toBe("bestFitModel");
    expect(parseBestFitBasis("modelSd")).toBe("modelSd");
    expect(parseBestFitBasis("other")).toBeNull();
    expect(parseBestFitBasis(undefined)).toBeNull();
    // The type itself no longer includes the old name.
    expect(isBestFitBasis("aumPct")).toBe(false);
  });
});

describe("Best fit SD % (typed per AMC)", () => {
  it("is a % above 0 and under 100", () => {
    expect([7.49, 0.01, 99.9].every(isBestFitSdPct)).toBe(true);
    expect([0, -1, 100, Number.NaN, Number.POSITIVE_INFINITY, "7.5", null].some(isBestFitSdPct)).toBe(false);
  });

  it("keeps listed slugs with a valid %, drops the rest, and rejects a non-map", () => {
    expect(sanitizeBestFitSdPctByAmc({ "hdfc-mutual-fund": 8.5, "uti-mutual-fund": 0, "made-up-fund": 5 }, SLUGS)).toEqual({ "hdfc-mutual-fund": 8.5 });
    expect(sanitizeBestFitSdPctByAmc(undefined, SLUGS)).toEqual({});
    expect(sanitizeBestFitSdPctByAmc(null, SLUGS)).toEqual({});
    expect(sanitizeBestFitSdPctByAmc([8.5], SLUGS)).toBeNull();
    expect(sanitizeBestFitSdPctByAmc("8.5", SLUGS)).toBeNull();
  });
});
