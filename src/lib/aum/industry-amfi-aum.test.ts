import { describe, expect, it, vi } from "vitest";
import {
  checkAgainstPrevious,
  missingMonths,
  parseMonthlyReportCategoryAum,
  runIndustryAmfiAumIngestion,
  type AmfiMonthAum,
} from "./industry-amfi-aum";
import { buildAumDaily } from "./industry-amfi-model";
import { industryPoints, isDebtRate } from "./industry-amfi-series";
import {
  countPrivateEdits,
  EMPTY_PRIVATE_EDITS,
  overlayIndustryDebtRate,
  parsePrivateEdits,
  withIndustryDebtRate,
  withoutCell,
} from "@/lib/private-edits/overlay";

const OCT = { year: 2026, month: 10 };
const NAUM = "Net Assets Under Management as on October 31, 2026 (INR in crore)";

// The Monthly Report's shape (rows as SheetJS header:1 arrays), trimmed: the
// open-ended block (A) with Roman-numbered category headers and scheme rows,
// a close-ended block (B), interval schemes (C, one row per type) and the
// Grand Total. Column 2 stands in for the folios / flows columns.
const REPORT: unknown[][] = [
  ["Sr", "Scheme Name", "No. of Folios", NAUM],
  ["A", "Open ended Schemes", null, null],
  ["I", "Income/Debt Oriented Schemes", null, null],
  ["i", "Overnight Fund", 1, 1000],
  ["ii", "Liquid Fund", 1, 5000],
  ["iii", "Corporate Bond Fund", 1, 4000],
  ["", "Sub Total - I (i+ii+iii)", null, 10000],
  ["II", "Growth/Equity Oriented Schemes", null, null],
  ["i", "Large Cap Fund", 1, 20000],
  ["iii", "Flexi Cap Fund", 1, 15000], // AMFI's serial column has typos
  ["", "Sub Total - II", null, 35000],
  ["III", "Hybrid Schemes", null, null],
  ["i", "Balanced Advantage", 1, 8000],
  ["IV", "Solution Oriented Schemes", null, null],
  ["i", "Retirement Fund", 1, 600],
  ["V", "Other Schemes", null, null],
  ["i", "Index Funds", 1, 3000],
  ["ii", "Other ETFs", 1, 9000],
  ["iii", "Fund of funds investing overseas", 1, 400],
  ["", "Total A", null, 57000],
  ["B", "Close Ended Schemes", null, null],
  ["I", "Income/Debt Oriented Schemes", null, null],
  ["i", "Fixed Term Plan", 1, 700],
  ["II", "Growth/Equity Oriented Schemes", null, null],
  ["i", "ELSS", 1, 300],
  ["", "Total B", null, 1000],
  ["C", "Interval Schemes", null, null],
  ["I", "Income/Debt Oriented Schemes", 1, 50],
  ["", "Total C", null, 50],
  ["", "Grand Total", null, 67050],
];

describe("parseMonthlyReportCategoryAum", () => {
  it("sums each category across open, close-ended and interval schemes", () => {
    const r = parseMonthlyReportCategoryAum(REPORT, OCT);
    expect(r).toMatchObject({
      reportMonth: "2026-10",
      equityCr: 35300,
      debtCr: 10750,
      liquidCr: 5000,
      overnightCr: 1000,
      hybridCr: 8000,
      solutionOrientedCr: 600,
      othersCr: 12400,
      grandTotalCr: 67050,
      sourceUrl: "https://portal.amfiindia.com/spages/amoct2026repo.xls",
    });
  });

  it("refuses a month whose categories don't add up to the Grand Total", () => {
    const rows = REPORT.map((r) => (r[1] === "Grand Total" ? ["", "Grand Total", null, 60000] : r));
    expect(() => parseMonthlyReportCategoryAum(rows, OCT)).toThrow(/add to 67050, Grand Total 60000/);
  });

  it("refuses another month's file", () => {
    expect(() => parseMonthlyReportCategoryAum(REPORT, { year: 2026, month: 11 })).toThrow(/expected november/);
  });

  it("refuses a sheet without the net AUM column", () => {
    expect(() => parseMonthlyReportCategoryAum(REPORT.slice(1), OCT)).toThrow(/column not found/);
  });
});

const row = (reportMonth: string, equityCr: number, grandTotalCr: number): AmfiMonthAum => ({
  reportMonth,
  equityCr,
  hybridCr: 0,
  solutionOrientedCr: 0,
  othersCr: 0,
  debtCr: grandTotalCr - equityCr,
  liquidCr: 0,
  overnightCr: 0,
  grandTotalCr,
  sourceUrl: "x",
});

describe("checks and gaps", () => {
  it("flags a month far from the one before", () => {
    expect(() => checkAgainstPrevious(row("2026-10", 100, 200), row("2026-09", 100, 200))).not.toThrow();
    expect(() => checkAgainstPrevious(row("2026-10", 140, 200), row("2026-09", 100, 200))).toThrow(/equity/);
    expect(() => checkAgainstPrevious(row("2026-10", 100, 300), row("2026-09", 100, 200))).toThrow(/Grand Total/);
  });

  it("lists missing months from Apr 2022 to the target, oldest first", () => {
    const have = new Set<string>();
    for (let y = 2022; y <= 2026; y++) for (let m = 1; m <= 12; m++) have.add(`${y}-${String(m).padStart(2, "0")}`);
    have.delete("2024-02");
    have.delete("2026-10");
    expect(missingMonths(have, { year: 2026, month: 11 })).toEqual([
      { year: 2024, month: 2 },
      { year: 2026, month: 10 },
    ]);
    expect(missingMonths(new Set(), { year: 2022, month: 5 })).toEqual([
      { year: 2022, month: 4 },
      { year: 2022, month: 5 },
    ]);
  });
});

describe("runIndustryAmfiAumIngestion", () => {
  const stored = [row("2026-09", 35000, 57000)];
  const deps = (status: number) => {
    const upsert = vi.fn(async () => undefined);
    const fetchImpl = vi.fn(async () => new Response(status === 200 ? "xls" : null, { status })) as unknown as typeof fetch;
    // Every month before Sep 2026 counts as stored, so only Oct is fetched.
    const all = [...stored];
    for (let y = 2022; y <= 2026; y++)
      for (let m = 1; m <= 12; m++) {
        const k = `${y}-${String(m).padStart(2, "0")}`;
        if (k >= "2022-04" && k < "2026-09") all.push(row(k, 35000, 57000));
      }
    return { upsert, fetchImpl, existing: async () => all, readRows: () => REPORT };
  };

  it("writes the new month", async () => {
    const d = deps(200);
    const r = await runIndustryAmfiAumIngestion({ target: OCT, ...d });
    expect(r.status).toBe("written");
    expect(r.written).toEqual(["2026-10"]);
    expect(d.upsert).toHaveBeenCalledWith(expect.objectContaining({ reportMonth: "2026-10", equityCr: 35300 }));
  });

  it("is quiet while AMFI hasn't published", async () => {
    const d = deps(404);
    const r = await runIndustryAmfiAumIngestion({ target: OCT, ...d });
    expect(r.status).toBe("not-published");
    expect(d.upsert).not.toHaveBeenCalled();
  });

  it("does nothing when the target month is stored", async () => {
    const d = deps(200);
    const r = await runIndustryAmfiAumIngestion({ target: { year: 2026, month: 9 }, ...d });
    expect(r.status).toBe("up-to-date");
    expect(d.fetchImpl).not.toHaveBeenCalled();
  });
});

describe("buildAumDaily", () => {
  const anchors = [
    { month: "2026-09", ex_debt: 600, debt: 400, equity: 400, hybrid: 100, solution_oriented: 0 },
    { month: "2026-10", ex_debt: 660, debt: 420, equity: 450, hybrid: 100, solution_oriented: 0 },
  ];
  const closes = [
    { d: "2026-09-29", close: 100 },
    { d: "2026-09-30", close: 100 },
    { d: "2026-10-01", close: 101 },
    { d: "2026-10-15", close: 103 },
    { d: "2026-10-30", close: 102 },
    { d: "2026-11-02", close: 104 },
  ];

  it("lands each month on its AMFI figures and runs provisional after the last one", () => {
    const b = buildAumDaily(anchors, closes, 0.07);
    const oct30 = b.rows.find((r) => r.d === "2026-10-30")!;
    expect(oct30.is_anchor).toBe(true);
    expect(oct30.equity).toBeCloseTo(450, 6);
    expect(oct30.total).toBeCloseTo(1080, 6);
    const nov2 = b.rows.find((r) => r.d === "2026-11-02")!;
    expect(nov2.is_provisional).toBe(true);
    expect(nov2.equity).toBeCloseTo((450 * 104) / 102, 6);
    expect(b.rows[0].d).toBe("2026-10-01");
  });
});

describe("debt growth rate", () => {
  const anchors = [
    { month: "2026-09", ex_debt: 600, debt: 400, equity: 400, hybrid: 100, solution_oriented: 0 },
    { month: "2026-10", ex_debt: 660, debt: 420, equity: 450, hybrid: 100, solution_oriented: 0 },
  ];
  const closes = [
    { d: "2026-09-30", close: 100 },
    { d: "2026-10-15", close: 103 },
    { d: "2026-10-30", close: 102 },
    { d: "2026-12-30", close: 102 },
  ];

  it("moves only total AUM, and month-ends stay on AMFI's figure", () => {
    const at7 = industryPoints({ anchors, closes }, 0.07);
    const at10 = industryPoints({ anchors, closes }, 0.1);
    const oct30 = (ps: typeof at7) => ps.find((p) => p.date === "2026-10-30")!;
    expect(oct30(at7).totalCr).toBeCloseTo(1080, 6);
    expect(oct30(at10).totalCr).toBeCloseTo(1080, 6);
    const dec30 = (ps: typeof at7) => ps.find((p) => p.date === "2026-12-30")!;
    expect(dec30(at10).equityCr).toBeCloseTo(dec30(at7).equityCr, 9);
    expect(dec30(at10).totalCr).toBeCloseTo(660 + 420 * Math.pow(1.1, 61 / 365), 6);
    expect(dec30(at10).provisional).toBe(true);
  });

  it("bounds the rate and lets a visitor's own rate win", () => {
    expect(isDebtRate(0.08)).toBe(true);
    expect(isDebtRate(-0.01)).toBe(false);
    expect(isDebtRate(0.31)).toBe(false);
    const e = withIndustryDebtRate(EMPTY_PRIVATE_EDITS, 0.1);
    expect(overlayIndustryDebtRate(0.08, e)).toBe(0.1);
    expect(overlayIndustryDebtRate(0.08, EMPTY_PRIVATE_EDITS)).toBe(0.08);
    expect(countPrivateEdits(e)).toBe(1);
    expect(parsePrivateEdits(JSON.stringify(e)).industryDebtRate).toBe(0.1);
    expect(withoutCell(e, { kind: "industryDebtRate" }).industryDebtRate).toBeUndefined();
  });
});
