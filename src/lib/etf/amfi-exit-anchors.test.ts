import { describe, expect, it, vi } from "vitest";

// The module imports the DB client at load time; the pure helpers under test never touch it.
vi.mock("../db/client", () => ({ db: {} }));

import {
  calendarMonthEnd,
  collectMonthEndRows,
  fetchAmfiGoldSilverDay,
  fromAmfiDate,
  looksLikeGoldSilverEtf,
  monthRange,
  monthsToLoad,
  toAmfiDate,
  type AmfiEtfRow,
} from "./amfi-exit-anchors";
import { classifyCrisilName } from "./crisil-name-map";

describe("date helpers", () => {
  it("round-trips AMFI's DD-Mon-YYYY", () => {
    expect(toAmfiDate("2026-11-30")).toBe("30-Nov-2026");
    expect(toAmfiDate("2025-10-01")).toBe("01-Oct-2025");
    expect(fromAmfiDate("30-Nov-2026")).toBe("2026-11-30");
    expect(fromAmfiDate("1-Oct-2025")).toBe("2025-10-01");
    expect(fromAmfiDate("2026-11-30")).toBeNull();
  });

  it("finds calendar month-ends, including February", () => {
    expect(calendarMonthEnd("2026-02")).toBe("2026-02-28");
    expect(calendarMonthEnd("2025-12")).toBe("2025-12-31");
    expect(calendarMonthEnd("2026-11")).toBe("2026-11-30");
  });

  it("lists months across a year end", () => {
    expect(monthRange("2025-11", "2026-02")).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
  });
});

describe("monthsToLoad", () => {
  it("reloads every month since Oct-25 on the first run", () => {
    const m = monthsToLoad("2026-12-11", new Set());
    expect(m[0]).toBe("2025-10");
    expect(m[m.length - 1]).toBe("2026-11");
    expect(m).toHaveLength(14);
  });

  it("afterwards re-reads only the last two completed months", () => {
    const loaded = new Set(monthRange("2025-10", "2026-11"));
    expect(monthsToLoad("2026-12-11", loaded)).toEqual(["2026-10", "2026-11"]);
    expect(monthsToLoad("2027-01-02", loaded)).toEqual(["2026-11", "2026-12"]);
  });

  it("never asks for the current month", () => {
    expect(monthsToLoad("2026-12-31", new Set(monthRange("2025-10", "2026-11")))).not.toContain("2026-12");
  });
});

describe("collectMonthEndRows", () => {
  const full = (day: string, names: string[]): AmfiEtfRow[] => names.map((n, i) => ({ schemeName: n, navDate: day, aumCr: 100 + i }));
  const many = Array.from({ length: 12 }, (_, i) => `Scheme ${i} Gold ETF`);

  it("keeps the weekend row for schemes with a Sunday NAV and Friday for the rest", async () => {
    const byDay: Record<string, AmfiEtfRow[]> = {
      "2025-11-30": [
        { schemeName: "SBI Gold ETF", navDate: "2025-11-30", aumCr: 15282.15 },
        { schemeName: "Axis Gold ETF", navDate: "2025-11-30", aumCr: 3089.92 },
      ],
      "2025-11-29": [],
      "2025-11-28": [...full("2025-11-28", many), { schemeName: "SBI Gold ETF", navDate: "2025-11-28", aumCr: 1 }],
    };
    const fetchDay = vi.fn(async (iso: string) => byDay[iso] ?? []);
    const { rows, daysRead } = await collectMonthEndRows("2025-11", fetchDay);
    expect(daysRead).toEqual(["2025-11-30", "2025-11-29", "2025-11-28"]);
    expect(rows.find((r) => r.schemeName === "SBI Gold ETF")).toEqual({ schemeName: "SBI Gold ETF", navDate: "2025-11-30", aumCr: 15282.15 });
    expect(rows.filter((r) => r.navDate === "2025-11-28")).toHaveLength(12);
  });

  it("stops at the calendar month-end when it is a normal trading day", async () => {
    const fetchDay = vi.fn(async (iso: string) => full(iso, many));
    const { daysRead } = await collectMonthEndRows("2025-10", fetchDay);
    expect(daysRead).toEqual(["2025-10-31"]);
  });

  it("ignores rows dated other than the requested day", async () => {
    const fetchDay = vi.fn(async (iso: string) => (iso === "2026-03-31" ? full("2026-03-30", many) : iso === "2026-03-30" ? full(iso, many) : []));
    const { rows, daysRead } = await collectMonthEndRows("2026-03", fetchDay);
    expect(daysRead).toEqual(["2026-03-31", "2026-03-30"]);
    expect(rows.every((r) => r.navDate === "2026-03-30")).toBe(true);
  });
});

describe("fetchAmfiGoldSilverDay", () => {
  it("keeps Gold/Silver ETFs only and parses AMFI's fields", async () => {
    const data = [
      { schemeName: "Kotak Gold ETF Fund", navDate: "30-Sep-2026", dailyAUM: 14401.811 },
      { schemeName: "Kotak Gold Silver Passive FOF", navDate: "30-Sep-2026", dailyAUM: 1097.83 },
      { schemeName: "HDFC Gold ETF Fund of Fund", navDate: "30-Sep-2026", dailyAUM: 12013.27 },
      { schemeName: "Nippon India ETF Nifty 50 BeES", navDate: "30-Sep-2026", dailyAUM: 50000 },
      { schemeName: "Quant Silver ETF", navDate: "30-Sep-2026", dailyAUM: null },
    ];
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ data }), { status: 200 })) as unknown as typeof fetch;
    const rows = await fetchAmfiGoldSilverDay("2026-09-30", fetchImpl);
    expect(rows).toEqual([{ schemeName: "Kotak Gold ETF Fund", navDate: "2026-09-30", aumCr: 14401.811 }]);
    const body = JSON.parse((fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0][1].body as string);
    expect(body).toMatchObject({ category: 5, subCategory: 38, reportDate: "30-Sep-2026" });
  });
});

describe("AMFI names", () => {
  it("maps every Gold/Silver ETF name AMFI shows for Sep-26 / Nov-26", () => {
    const names = [
      "360 ONE Gold ETF", "360 ONE Silver ETF", "ANGEL ONE Gold ETF", "Angel One Silver ETF",
      "Aditya Birla Sun Life Gold Exchange Traded Fund", "Aditya Birla Sun Life Silver ETF", "Axis Gold ETF", "Axis Silver ETF",
      "Bandhan Gold ETF", "Bandhan Silver ETF", "Baroda BNP Paribas Gold ETF", "Choice Gold ETF", "DSP Gold ETF", "DSP Silver ETF",
      "Edelweiss Gold ETF", "Edelweiss Silver ETF", "Groww Gold ETF", "Groww Silver ETF", "HDFC Gold ETF", "HDFC Silver ETF",
      "HSBC Gold ETF", "ICICI Prudential Gold ETF", "ICICI Prudential Silver ETF", "Invesco India Gold Exchange Traded Fund",
      "Kotak Gold ETF Fund", "Kotak Silver ETF", "LIC MF Gold Exchange Traded Fund", "Mirae Asset Gold ETF", "Mirae Asset Silver ETF",
      "Motilal Oswal Gold ETF", "Motilal Oswal Silver ETF", "Nippon India ETF Gold BeES", "Nippon India Silver ETF", "Quant Silver ETF",
      "Quantum Gold ETF", "SBI Gold ETF", "SBI Silver ETF", "Tata Gold Exchange Traded Fund", "Tata Silver Exchange Traded Fund",
      "The Wealth Company Gold ETF", "UTI Gold Exchange Traded Fund", "UTI Silver Exchange Traded Fund", "Union Gold ETF",
      "Zerodha CASE Gold ETF", "Zerodha CASE Silver ETF",
    ];
    expect(names).toHaveLength(45);
    for (const n of names) {
      expect(looksLikeGoldSilverEtf(n), n).toBe(true);
      expect(classifyCrisilName(n).type, n).toBe("mapped");
    }
  });
});
