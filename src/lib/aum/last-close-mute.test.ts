import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { replaceLastCloseLogSql } from "./last-close-mute";

const render = (date: string, isins: string[]) => new PgDialect().sqlToQuery(replaceLastCloseLogSql(date, isins));

describe("replaceLastCloseLogSql", () => {
  it("binds the ISIN list as one jsonb param, whatever its length", () => {
    const isins = Array.from({ length: 1187 }, (_, i) => `INE${String(i).padStart(9, "0")}`);
    const q = render("2026-12-01", isins);
    // 1 jsonb list + the date twice (delete filter, insert value): never one param per ISIN.
    expect(q.params).toEqual([JSON.stringify(isins), "2026-12-01", "2026-12-01"]);
  });

  it("touches only the given date, in the real table, using the unique (isin, date) index", () => {
    const q = render("2026-12-01", ["INE934C01018"]);
    expect(q.sql).toContain(`delete from "isin_last_close_log"`);
    expect(q.sql).toContain(`insert into "isin_last_close_log" (isin, snapshot_date)`);
    expect(q.sql).toMatch(/where snapshot_date = \$2::date\s+and isin not in \(select isin from wanted\)/);
    expect(q.sql).toContain("on conflict (isin, snapshot_date) do nothing");
    expect(q.sql).toContain("jsonb_array_elements_text($1::jsonb)");
  });

  it("an empty list still binds a valid jsonb array (clears today's rows, inserts none)", () => {
    expect(render("2026-12-01", []).params[0]).toBe("[]");
  });
});
