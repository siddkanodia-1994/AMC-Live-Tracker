import { describe, expect, it } from "vitest";
import { parseScorePath, scoreHref } from "./score-nav";

describe("parseScorePath", () => {
  it("maps the old site's routes", () => {
    expect(parseScorePath("/dashboard")).toEqual({ page: "dashboard" });
    expect(parseScorePath("/rankings")).toEqual({ page: "rankings" });
    expect(parseScorePath("/amc")).toEqual({ page: "amc" });
    expect(parseScorePath("/amc/hdfc")).toEqual({ page: "amc-detail", slug: "hdfc" });
    expect(parseScorePath("/category/flexi-cap")).toEqual({ page: "category", name: "flexi-cap" });
    expect(parseScorePath("/valuations")).toEqual({ page: "valuations" });
  });
  it("decodes an encoded category once", () => {
    expect(parseScorePath(`/category/${encodeURIComponent("fund-of-funds-&-more")}`)).toEqual({ page: "category", name: "fund-of-funds-&-more" });
  });
  it("falls back to the Dashboard for anything unknown", () => {
    expect(parseScorePath(null)).toEqual({ page: "dashboard" });
    expect(parseScorePath("/login")).toEqual({ page: "dashboard" });
    expect(parseScorePath("/amc/hdfc/extra")).toEqual({ page: "amc-detail", slug: "hdfc" });
  });
  it("round-trips through the address bar", () => {
    const href = scoreHref("/amc/hdfc");
    expect(href).toBe("?score=%2Famc%2Fhdfc");
    expect(parseScorePath(new URLSearchParams(href).get("score"))).toEqual({ page: "amc-detail", slug: "hdfc" });
  });
});
