import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// AMC Score is another team's Supabase project. The ported code may read it,
// and may write exactly one thing -- the RTA page's shared assumptions row --
// as the old site does. It must never touch this app's own Neon database.
const ROOTS = ["src/lib/score", "src/components/amc/score"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(n) && !n.endsWith(".test.ts") ? [p] : [];
  });
}
const sources = ROOTS.flatMap(files).map((p) => ({ p, s: readFileSync(p, "utf8") }));

describe("AMC Score guards", () => {
  it("has the ported files", () => {
    expect(sources.length).toBeGreaterThan(10);
  });

  it("writes only the RTA assumptions row (upsert on rta_assumptions)", () => {
    const writes = sources.flatMap(({ p, s }) =>
      [...s.matchAll(/\.(insert|update|upsert|delete)\(/g)]
        .map((m) => ({ p, call: m[1], ctx: s.slice(Math.max(0, m.index! - 160), m.index! + 20) }))
        // Set/Map .delete(x) on plain collections is not a Supabase call.
        .filter((w) => !(w.call === "delete" && /\bnext\.delete\(/.test(w.ctx))),
    );
    expect(writes.map((w) => `${w.p}:${w.call}`)).toEqual(["src/components/amc/score/pages/rta.tsx:upsert"]);
    expect(writes[0].ctx).toContain('from("rta_assumptions")');
  });

  it("calls only the four read-only RPCs", () => {
    const rpcs = new Set(sources.flatMap(({ s }) => [...s.matchAll(/\.rpc\("([a-z_0-9]+)"/g)].map((m) => m[1])));
    expect([...rpcs].sort()).toEqual(["compute_flow_momentum", "compute_flows", "compute_flows_detail", "get_snapshot_dates"]);
  });

  it("calls no Supabase edge functions", () => {
    for (const { p, s } of sources) expect(s, p).not.toMatch(/functions\.invoke|\/functions\/v1/);
  });

  it("never imports this app's database or server-only Score key", () => {
    for (const { p, s } of sources) {
      expect(s, p).not.toMatch(/from "@\/lib\/db/);
      expect(s, p).not.toMatch(/AMC_SCORE_SUPABASE_KEY\b/);
      expect(s, p).not.toMatch(/@neondatabase|drizzle-orm/);
    }
  });
});
