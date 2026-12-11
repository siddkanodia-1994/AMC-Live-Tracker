import { describe, expect, it } from "vitest";
import {
  DEFAULT_INDUSTRY_SIP_VIEW_SETTINGS,
  parseIndustrySipViewSettings,
  readIndustrySipViewSettings,
} from "./industry-sip-view-settings";

const saved = {
  ...DEFAULT_INDUSTRY_SIP_VIEW_SETTINGS,
  basis: "ind" as const,
  range: "from:2023-12-01" as const,
  avgDays: 30,
  shown: { ratio: false, regression: false, pe: true },
};

describe("Industry SIP view settings", () => {
  it("accepts a full save and returns the same settings", () => {
    const r = parseIndustrySipViewSettings(saved);
    expect(r).toEqual({ ok: true, value: saved });
  });

  it("accepts a null range (follow the Ratio / Regression period)", () => {
    expect(parseIndustrySipViewSettings({ ...saved, range: null }).ok).toBe(true);
  });

  it.each([
    ["basis", { basis: "nope" }],
    ["range", { range: "9y" }],
    ["avgDays", { avgDays: 0 }],
    ["avgDays", { avgDays: 30.5 }],
    ["avgMonths", { avgMonths: { sip: 1, netflow: 13, bulk: 3 } }],
    ["shown", { shown: { ratio: true, pe: true } }],
    ["sipShift", { sipShift: 7 }],
    ["mode", { mode: undefined }],
  ])("refuses a bad %s", (field, patch) => {
    const r = parseIndustrySipViewSettings({ ...saved, ...patch });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(field);
  });

  it("reads a missing or stale row as the defaults", () => {
    expect(readIndustrySipViewSettings(null)).toEqual(DEFAULT_INDUSTRY_SIP_VIEW_SETTINGS);
    expect(readIndustrySipViewSettings({ basis: "ind" })).toEqual(DEFAULT_INDUSTRY_SIP_VIEW_SETTINGS);
  });
});
