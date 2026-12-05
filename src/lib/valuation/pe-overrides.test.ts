import { describe, expect, it } from "vitest";
import { isPeMultiple, sanitizePeOverrides, withPeOverride } from "./pe-overrides";

const SLUGS = new Set(["hdfc-mutual-fund", "sbi-mutual-fund"]);

describe("PE overrides", () => {
  it("accepts a PE above 0 and at most 500x", () => {
    expect(isPeMultiple(35)).toBe(true);
    expect(isPeMultiple(0)).toBe(false);
    expect(isPeMultiple(501)).toBe(false);
    expect(isPeMultiple(Number.NaN)).toBe(false);
  });

  it("keeps only listed AMCs and valid multiples", () => {
    expect(
      sanitizePeOverrides(
        { "hdfc-mutual-fund": { bear: 35, base: "x", bull: 45 }, "unknown-amc": { base: 30 }, "sbi-mutual-fund": { bear: -1 } },
        SLUGS
      )
    ).toEqual({ "hdfc-mutual-fund": { bear: 35, base: null, bull: 45 } });
    expect(sanitizePeOverrides("junk", SLUGS)).toEqual({});
  });

  it("sets and clears one scenario; an AMC left with nothing is dropped", () => {
    const a = withPeOverride({}, "hdfc-mutual-fund", "base", 40);
    expect(a).toEqual({ "hdfc-mutual-fund": { bear: null, base: 40, bull: null } });
    const b = withPeOverride(a, "hdfc-mutual-fund", "bear", 35);
    expect(b["hdfc-mutual-fund"]).toEqual({ bear: 35, base: 40, bull: null });
    expect(withPeOverride(withPeOverride(b, "hdfc-mutual-fund", "bear", null), "hdfc-mutual-fund", "base", null)).toEqual({});
  });
});

import { sanitizeSdLevelsByAmc, sdLevelsForAmc } from "./valuation-settings";

describe("SD levels by AMC (storage)", () => {
  it("keeps listed AMCs with valid levels only; a bad map is rejected", () => {
    expect(sanitizeSdLevelsByAmc({ "hdfc-mutual-fund": { base: -1, spread: 1 }, "unknown-amc": { base: 0, spread: 1 }, "sbi-mutual-fund": { base: -3, spread: 1 } }, SLUGS)).toEqual({
      "hdfc-mutual-fund": { base: -1, spread: 1 },
    });
    expect(sanitizeSdLevelsByAmc(undefined, SLUGS)).toEqual({});
    expect(sanitizeSdLevelsByAmc([1], SLUGS)).toBeNull();
  });
  it("keeps a Base from −2 to +2 SD, the outer options", () => {
    expect(sanitizeSdLevelsByAmc({ "hdfc-mutual-fund": { base: -2, spread: 1 }, "sbi-mutual-fund": { base: -2.5, spread: 1 } }, SLUGS)).toEqual({
      "hdfc-mutual-fund": { base: -2, spread: 1 },
    });
    expect(sanitizeSdLevelsByAmc({ "hdfc-mutual-fund": { base: 1.5, spread: 1 }, "sbi-mutual-fund": { base: 2, spread: 0.5 } }, SLUGS)).toEqual({
      "hdfc-mutual-fund": { base: 1.5, spread: 1 },
      "sbi-mutual-fund": { base: 2, spread: 0.5 },
    });
    expect(sanitizeSdLevelsByAmc({ "hdfc-mutual-fund": { base: 2.5, spread: 1 } }, SLUGS)).toEqual({});
  });
  it("falls back to the default for an AMC without its own", () => {
    const d = { base: 0, spread: 1 };
    expect(sdLevelsForAmc(d, { "hdfc-mutual-fund": { base: -0.5, spread: 1 } }, "hdfc-mutual-fund")).toEqual({ base: -0.5, spread: 1 });
    expect(sdLevelsForAmc(d, {}, "sbi-mutual-fund")).toBe(d);
  });
});
