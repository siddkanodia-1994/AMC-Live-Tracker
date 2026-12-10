import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// RTA is the RTA Live AUM Tracker (Saket's), ported in. Its data stays in its own
// Supabase: we read it with the publishable key, and the only writes are its five
// shared Saves (plus their ops-log line and the debt-rate rebuild), exactly as the
// old site makes them, and only once its secret key is set on this server.
const ROOTS = ["src/lib/rta", "src/components/amc/rta", "src/app/api/rta"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(n) && !n.endsWith(".test.ts") ? [p] : [];
  });
}
const sources = ROOTS.flatMap(files).map((p) => ({ p, s: readFileSync(p, "utf8") }));
// Ported, now unused: the secret-key client and the AUM rebuild (Saves go through his site instead).
const DEAD = ["src/lib/rta/server/supabase.ts", "src/lib/rta/server/rebuildAum.ts"];
const SAVE_ROUTES = ["default-view", "valuation", "market-share", "forecast", "debt-rate"].map((r) => `src/app/api/rta/${r}/route.ts`);

describe("RTA guards", () => {
  it("has the ported files", () => {
    expect(sources.length).toBeGreaterThan(30);
  });

  it("never writes Supabase itself: every Save goes through the RTA site's own endpoint", () => {
    const live = sources.filter(({ p }) => !DEAD.includes(p));
    const writers = live.filter(({ s }) => /\.(insert|update|upsert|delete)\(/.test(s.replace(/\b(next|set|map|seen|subs|n)\.delete\(/g, ""))).map(({ p }) => p);
    expect(writers).toEqual([]);
    // Nothing reaches the secret-key client or the rebuild any more.
    expect(live.filter(({ s }) => /server\/supabase"|\/rebuildAum"|supabaseAdmin|RTA_SUPABASE_SECRET_KEY/.test(s)).map(({ p }) => p)).toEqual([]);
  });

  it("forwards each Save, validated, to the matching endpoint on the RTA site", () => {
    for (const r of SAVE_ROUTES) {
      const s = readFileSync(r, "utf8");
      const name = r.split("/").at(-2)!;
      expect(s, r).toContain(`forwardRtaSave("${name}", req, `);
      expect(s, r).not.toMatch(/=>\s*true\)/);
    }
    const proxy = readFileSync("src/lib/rta/server/save-proxy.ts", "utf8");
    expect(proxy).toContain('RTA_SITE = "https://rta-live-aum-tracker.vercel.app"');
    expect(proxy).toContain("fetch(`${RTA_SITE}/api/${route}`");
  });

  it("calls no RPCs or edge functions", () => {
    expect(sources.filter(({ s }) => /\.rpc\(|functions\.invoke\(/.test(s)).map(({ p }) => p)).toEqual([]);
  });

  it("never exposes a Supabase key to the browser", () => {
    expect(sources.filter(({ s }) => /NEXT_PUBLIC_/.test(s)).map(({ p }) => p)).toEqual([]);
    // Client components may import server modules for types only.
    for (const { p, s } of sources.filter(({ s }) => s.includes('"use client"'))) {
      const serverImports = [...s.matchAll(/^import (?!type )[^;]*from "[^"]*(?:\/server\/|\/load"|\/load-all")[^;]*;/gm)].map((m) => m[0]);
      expect(serverImports, p).toEqual([]);
    }
  });

  it("touches this app's Neon only to read DHAN prices, in dhan-live.ts", () => {
    const neon = sources.filter(({ s }) => /@\/lib\/db\//.test(s)).map(({ p }) => p);
    expect(neon).toEqual(["src/lib/rta/server/dhan-live.ts"]);
    const s = readFileSync("src/lib/rta/server/dhan-live.ts", "utf8");
    expect(s).not.toMatch(/\.(insert|update|delete)\(|onConflict|sql`/);
  });

  it("reads Supabase with the publishable key only", async () => {
    const { readKey } = await import("./load");
    expect(readKey({ RTA_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abc" })).toBe("sb_publishable_abc");
    expect(readKey({})).toBeUndefined();
    expect(() => readKey({ RTA_SUPABASE_PUBLISHABLE_KEY: "sb_secret_abc" })).toThrow(/publishable/);
  });
});

describe("RTA styles", () => {
  it("scopes every rule in rta.css to .aa.aa-rta, so nothing leaks into AUM, SCORE or other tabs", () => {
    const css = ["rta.css", "rta-overrides.css"].map((f) => readFileSync(`src/components/amc/rta/${f}`, "utf8")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
    const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith("@"));
    expect(selectors.length).toBeGreaterThan(200);
    const loose = selectors.flatMap((s) => s.split(",")).map((s) => s.trim()).filter((s) => !s.startsWith(".aa.aa-rta"));
    expect(loose).toEqual([]);
  });
});

describe("RTA text spacing", () => {
  // Next 16's compiler drops a leading space from JSX text that starts right after an element or
  // {expression} and runs onto the next line (Next 15, the old site's, kept it: "Bottom-up takes"
  // rendered "Bottom-uptakes"). The port writes those spaces as {" "}; this keeps it that way.
  it("has no JSX text whose leading space the compiler would drop", async () => {
    const ts = await import("typescript");
    const bad: string[] = [];
    for (const { p, s } of sources.filter(({ p }) => p.endsWith(".tsx"))) {
      const sf = ts.createSourceFile(p, s, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (n: import("typescript").Node) => {
        if (n.kind === ts.SyntaxKind.JsxText) {
          const raw = s.slice(n.pos, n.end);
          if (raw.includes("\n") && /^[ \t]+\S/.test(raw.split("\n")[0])) bad.push(`${p}:${sf.getLineAndCharacterOfPosition(n.pos).line + 1}`);
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
    expect(bad).toEqual([]);
  });
});

describe("RTA live quotes from DHAN rows", () => {
  it("takes today's row as last and the previous stored day as prevClose", async () => {
    vi.doMock("@/lib/db/client", () => ({ db: {} }));
    const { quoteFor } = await import("./server/dhan-live");
    const at = new Date("2026-12-04T05:00:00Z");
    const rows = [
      { key: "X", d: "2026-12-01", v: 100, at },
      { key: "X", d: "2026-12-04", v: 110, at },
      { key: "X", d: "2026-12-03", v: 105, at },
      { key: "Y", d: "2026-12-03", v: 50, at },
    ];
    expect(quoteFor(rows, "X", "2026-12-04")).toEqual({ last: 110, open: null, high: null, low: null, prevClose: 105, time: at.toISOString() });
    // No row for today (holiday, before the first live run): not live.
    expect(quoteFor(rows, "Y", "2026-12-04")).toBeNull();
    expect(quoteFor(rows, "Z", "2026-12-04")).toBeNull();
  });
});
