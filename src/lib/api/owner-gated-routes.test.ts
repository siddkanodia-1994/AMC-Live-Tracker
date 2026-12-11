import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Every route that writes a value AMC Analytics shows (and the weekly
// report reads) must be owner-only. Checked from the source, since importing
// the routes would open the production database.
const OWNER_ONLY_ROUTES = [
  "amc-analytics/inputs",
  "amc-analytics/estimate",
  "amc-analytics/pe-overrides",
  "amc-analytics/target-year",
  "sip-quarterly",
  "sip-industry-override",
  "sip-industry-estimate-toggle",
  "stock-correlation-defaults",
  "industry-sip-view-defaults",
];

describe("AMC Analytics shared writes", () => {
  it.each(OWNER_ONLY_ROUTES)("%s: POST is wrapped in withOwnerAuth", (route) => {
    const src = readFileSync(join(process.cwd(), "src/app/api", route, "route.ts"), "utf8");
    expect(src).toMatch(/export const POST = withOwnerAuth\(/);
    expect(src).not.toMatch(/export (async )?function (POST|PUT|PATCH|DELETE)/);
    expect(src).not.toMatch(/export const (PUT|PATCH|DELETE) =/);
  });
});
