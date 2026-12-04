// Modelled daily industry AUM (Rs Cr). Pure functions shared by the server rebuild,
// the bundled-data fallback and the live view.
//
// Excl. debt (equity + hybrid + solution-oriented + others):
//   anchors = month-end exit AUM; anchor date = last NIFTY 500 date on/before month-end.
//   raw_k = A0 * I_k / I_0 ; s = A1 / raw_N ; modelled_k = raw_k * (1 + (s - 1) * k / N).
// Debt (core = debt - liquid - overnight):
//   raw_k = D0 * (1 + g) ^ (calendar days since d0 / 365) ; same gap phasing to land on D1.
//   The phased gap is the month's net flow (plus anything the growth rate missed).
// After the last anchor both are provisional: no gap phasing.

export interface AumAnchor {
  month: string; // YYYY-MM
  ex_debt: number; // equity + hybrid + solution-oriented + others
  debt_core: number; // debt - liquid - overnight
  equity: number;
  hybrid: number;
  solution_oriented: number;
}

export interface IndexClose {
  d: string; // YYYY-MM-DD
  close: number;
}

export interface AumDailyRow {
  d: string;
  equity: number; // equity only (NIFTY 500 method)
  ehs: number; // equity + hybrid + solution-oriented (NIFTY 500 method)
  ex_debt: number;
  debt: number;
  total: number;
  ex_debt_raw: number;
  debt_raw: number;
  nifty500: number;
  segment_month: string;
  is_anchor: boolean;
  is_provisional: boolean;
}

export interface AumBuild {
  rows: AumDailyRow[];
  qa: { month: string; anchor_date: string; ex_gap: number; debt_gap: number; n: number }[];
  flags: string[];
}

const DAY = 86400000;
const days = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY);
const nextMonth = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
};

export function buildAumDaily(anchorsIn: AumAnchor[], niftyIn: IndexClose[], debtRate: number): AumBuild {
  const cal = [...niftyIn].filter((n) => n.close > 0).sort((a, b) => (a.d < b.d ? -1 : 1));
  const close = new Map(cal.map((n) => [n.d, n.close]));
  const anchors = [...anchorsIn].sort((a, b) => (a.month < b.month ? -1 : 1));
  const flags: string[] = [];

  // anchor date per month: last NIFTY 500 date within the month
  const dated: (AumAnchor & { ad: string })[] = [];
  for (const a of anchors) {
    const inMonth = cal.filter((n) => n.d.startsWith(a.month));
    if (!inMonth.length) {
      flags.push(`${a.month}: no NIFTY 500 date in the month — skipped`);
      continue;
    }
    dated.push({ ...a, ad: inMonth[inMonth.length - 1].d });
  }

  const rows: AumDailyRow[] = [];
  const qa: AumBuild["qa"] = [];
  for (let i = 1; i < dated.length; i++) {
    const p = dated[i - 1], c = dated[i];
    if (c.month !== nextMonth(p.month)) {
      flags.push(`${c.month}: previous month's anchor missing — segment skipped`);
      continue;
    }
    const seg = cal.filter((n) => n.d > p.ad && n.d <= c.ad);
    const n = seg.length;
    const i0 = close.get(p.ad)!;
    const exRaw = seg.map((x) => (p.ex_debt * x.close) / i0);
    const eqRaw = seg.map((x) => (p.equity * x.close) / i0);
    const ehsP = p.equity + p.hybrid + p.solution_oriented;
    const ehsRaw = seg.map((x) => (ehsP * x.close) / i0);
    const sEq = c.equity / eqRaw[n - 1];
    const sEhs = (c.equity + c.hybrid + c.solution_oriented) / ehsRaw[n - 1];
    const dRaw = seg.map((x) => p.debt_core * Math.pow(1 + debtRate, days(p.ad, x.d) / 365));
    const sEx = c.ex_debt / exRaw[n - 1];
    const sD = c.debt_core / dRaw[n - 1];
    seg.forEach((x, k) => {
      const f = (k + 1) / n;
      const ex = exRaw[k] * (1 + (sEx - 1) * f);
      const debt = dRaw[k] * (1 + (sD - 1) * f);
      rows.push({
        d: x.d,
        equity: eqRaw[k] * (1 + (sEq - 1) * f),
        ehs: ehsRaw[k] * (1 + (sEhs - 1) * f),
        ex_debt: ex,
        debt,
        total: ex + debt,
        ex_debt_raw: exRaw[k],
        debt_raw: dRaw[k],
        nifty500: x.close,
        segment_month: c.month,
        is_anchor: k === n - 1,
        is_provisional: false,
      });
    });
    qa.push({ month: c.month, anchor_date: c.ad, ex_gap: sEx - 1, debt_gap: sD - 1, n });
  }

  // provisional tail after the last anchor
  const last = dated[dated.length - 1];
  if (last) {
    const i0 = close.get(last.ad)!;
    for (const x of cal.filter((n) => n.d > last.ad)) {
      const ex = (last.ex_debt * x.close) / i0;
      const debt = last.debt_core * Math.pow(1 + debtRate, days(last.ad, x.d) / 365);
      const kx = x.close / i0;
      rows.push({
        d: x.d,
        equity: last.equity * kx,
        ehs: (last.equity + last.hybrid + last.solution_oriented) * kx,
        ex_debt: ex,
        debt,
        total: ex + debt,
        ex_debt_raw: ex,
        debt_raw: debt,
        nifty500: x.close,
        segment_month: x.d.slice(0, 7),
        is_anchor: false,
        is_provisional: true,
      });
    }
  }
  return { rows, qa, flags };
}

/** Extend from the latest modelled row to a live date (provisional path: index for the NIFTY 500 series, growth for debt). */
export function extendLive(
  last: { d: string; ex_debt: number; equity: number; ehs: number; debt: number; nifty500: number },
  d: string,
  nifty500: number,
  debtRate: number,
) {
  const k = nifty500 / last.nifty500;
  const ex = last.ex_debt * k;
  const debt = last.debt * Math.pow(1 + debtRate, days(last.d, d) / 365);
  return { ex_debt: ex, equity: last.equity * k, ehs: last.ehs * k, debt, total: ex + debt };
}
