import { describe, expect, it } from "vitest";
import { tailNavFetchStart } from "./tail-nav-range";

describe("tailNavFetchStart", () => {
  const anchors = ["2026-11-30", "2026-10-31"];

  it("reaches back to the earliest anchor when the caller starts later", () => {
    expect(tailNavFetchStart("2026-12-24", anchors)).toBe("2026-10-31");
  });

  it("stops shortly before the earliest anchor when the caller starts years earlier", () => {
    expect(tailNavFetchStart("2022-04-01", anchors)).toBe("2026-10-21");
  });

  it("keeps the caller's start inside the lookback, or with no anchors", () => {
    expect(tailNavFetchStart("2026-10-25", anchors)).toBe("2026-10-25");
    expect(tailNavFetchStart("2022-04-01", [])).toBe("2022-04-01");
  });
});
