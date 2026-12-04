"use client";
import type { ReactNode } from "react";
import type { AumRow, Basis } from "@/lib/rta/data";
import { ANNUAL_YEARS, type AnnualCo, type AumMethod, type Forecast } from "@/lib/rta/forecast";
import type { RtaKey } from "@/lib/rta/quarterly";
import { fmtShort, inr } from "@/lib/rta/stats";
import { Band } from "../ui";
import { annualModel, NIFTY_AUTO, TARGET_AUTO, type Col, type Year } from "@/lib/rta/projection";

const METHODS: { v: AumMethod; l: string }[] = [
  { v: "nifty", l: "NIFTY 50 levels + flows" },
  { v: "growth", l: "Simple AUM growth" },
  { v: "target", l: "Industry AUM targets" },
];

export default function AnnualPredictor({
  cur,
  name,
  basis,
  basisUnit,
  aumRows,
  niftyNow,
  fy26,
  fy27,
  q4Aum,
  shares,
  fc,
  field,
  edit,
  editNullable,
  setMethod,
  saveBar,
}: {
  cur: RtaKey;
  name: string;
  basis: Basis;
  basisUnit: string;
  aumRows: AumRow[];
  niftyNow: number;
  fy26: Col | null;
  fy27: Col;
  q4Aum: number | null;
  shares: number | null;
  fc: Forecast;
  field: (k: string, v: number | null) => string;
  edit: (k: string, v: string, set: (n: number) => Forecast) => void;
  editNullable: (k: string, v: string, set: (n: number | null) => Forecast) => void;
  setMethod: (m: AumMethod) => void;
  saveBar: ReactNode;
}) {
  const a = fc.annual;
  const co = a.co[cur];
  const below = true;
  const { years, endAum, eqNow, debtNow, nNow, niftyAt, fys, asOf } = annualModel({ cur, basis, aumRows, niftyNow, fy26, fy27, q4Aum, shares, fc });
  const first = years.find((y) => y.label === fy27.label)!;
  const last = years[years.length - 1];
  const cagrN = ANNUAL_YEARS[ANNUAL_YEARS.length - 1] - 27;
  const cagr = (f: (y: Year) => number | null) => {
    const s = f(first), e = f(last);
    return s && e && s > 0 && e > 0 ? Math.pow(e / s, 1 / cagrN) - 1 : null;
  };
  const pct = (v: number | null | undefined, dp = 1) => (v == null ? "—" : `${(v * 100).toFixed(dp)}%`);

  type Row = [string, (y: Year) => ReactNode, ((y: Year) => number | null) | null, string?];
  const rows: Row[] = [
    ...(a.method === "growth" ? [] : ([[`Industry ${basisUnit}, end-March (₹ Cr)`, (y) => inr(y.endAum), (y) => y.endAum]] as Row[])),
    [`Industry ${basisUnit}, year avg (₹ Cr)`, (y) => inr(y.aum), (y) => y.aum],
    [`${name} market share`, (y) => pct(y.share), null],
    ["AUM serviced, avg (₹ Cr)", (y) => inr(y.aum == null || y.share == null ? null : y.aum * y.share), (y) => (y.aum == null || y.share == null ? null : y.aum * y.share)],
    ["MF yield (bps)", (y) => y.yieldBps?.toFixed(2) ?? "—", null, "ms-yield"],
    [cur === "CAMS" ? "Asset-based MF revenue" : "MF Solutions revenue", (y) => inr(y.mf, 1), (y) => y.mf],
    [cur === "CAMS" ? "Non-asset MF + non-MF revenue" : "Issuer + International revenue", (y) => inr(y.other, 1), (y) => y.other],
    ["Total revenue", (y) => inr(y.total, 1), (y) => y.total, "ms-strong"],
    ["Opex (excl. depreciation)", (y) => inr(y.opex, 1), (y) => y.opex],
    ["EBITDA", (y) => inr(y.ebitda, 1), (y) => y.ebitda, "ms-strong"],
    ["EBITDA margin", (y) => pct(y.ebitda == null || !y.total ? null : y.ebitda / y.total), null],
    ...(below
      ? ([
          ["Other income", (y) => inr(y.oi, 1), (y) => y.oi],
          ["Interest", (y) => inr(y.int, 1), (y) => y.int],
          ["Depreciation", (y) => inr(y.dep, 1), (y) => y.dep],
          ["Profit before tax", (y) => inr(y.pbt, 1), (y) => y.pbt, "ms-strong"],
          ["PAT", (y) => inr(y.pat, 1), (y) => y.pat, "ms-strong"],
          ["PAT margin", (y) => pct(y.pat == null || !y.total ? null : y.pat / y.total), null],
          ["EPS (₹)", (y) => inr(y.eps, 2), (y) => y.eps, "ms-strong"],
        ] as Row[])
      : []),
  ];

  const coInputs: [keyof AnnualCo, string][] = [
    ["shareChgPp", "Market share change (pp a year)"],
    ...(fc.yieldPath.use ? [] : ([["yieldChgY", "MF yield change (% a year)"]] as [keyof AnnualCo, string][])),
    ["otherGrowthY", "Other revenue growth (% a year)"],
    ["opexGrowthY", "Opex growth (% a year)"],
    ...(below ? ([["depGrowthY", "Depreciation growth (% a year)"]] as [keyof AnnualCo, string][]) : []),
  ];
  const setCo = (k: keyof AnnualCo) => (n: number): Forecast => ({ ...fc, annual: { ...a, co: { ...a.co, [cur]: { ...co, [k]: n } } } });
  const setA = (patch: Partial<typeof a>): Forecast => ({ ...fc, annual: { ...a, ...patch } });

  return (
    <section className="pl-panel" aria-label="Annual predictor">
      <Band title={`${name} · annual predictor FY28E–FY30E`} unit="₹ Cr · builds on the FY27E above">
        {saveBar}
      </Band>
      <div className="vm-yearbar">
        <span className="vm-yearlbl">Industry AUM method</span>
        <div className="vm-seg" role="group" aria-label="Industry AUM method">
          {METHODS.map((m) => (
            <button key={m.v} type="button" aria-pressed={a.method === m.v} onClick={() => setMethod(m.v)}>
              {m.l}
            </button>
          ))}
        </div>
      </div>
      <div className="aa-controls">
        {a.method === "nifty" && (
          <>
            {fys.map((fy, i) => (
              <label key={fy} className="aa-field">
                NIFTY 50 · Mar-{fy}
                <input
                  className="aa-input ms-in"
                  inputMode="decimal"
                  placeholder={inr(niftyAt(i))}
                  value={field(`n${fy}`, a.nifty[i])}
                  onChange={(e) => editNullable(`n${fy}`, e.target.value, (n) => setA({ nifty: a.nifty.map((x, j) => (j === i ? n : x)) }))}
                />
              </label>
            ))}
            <label className="aa-field">
              Net inflows (% of AUM a year)
              <input className="aa-input ms-in" inputMode="decimal" value={field("flow", a.flowPct)} onChange={(e) => edit("flow", e.target.value, (n) => setA({ flowPct: n }))} />
            </label>
            {basis === "tot" && (
              <label className="aa-field">
                Debt AUM growth (% a year)
                <input className="aa-input ms-in" inputMode="decimal" value={field("dg", a.debtGrowth)} onChange={(e) => edit("dg", e.target.value, (n) => setA({ debtGrowth: n }))} />
              </label>
            )}
          </>
        )}
        {a.method === "growth" && (
          <label className="aa-field">
            Industry AUM growth (% a year)
            <input className="aa-input ms-in" inputMode="decimal" value={field("g", a.growth)} onChange={(e) => edit("g", e.target.value, (n) => setA({ growth: n }))} />
          </label>
        )}
        {a.method === "target" &&
          ANNUAL_YEARS.map((fy, i) => (
            <label key={fy} className="aa-field">
              Industry {basisUnit} · Mar-{fy}{" "}(₹ Cr)
              <input
                className="aa-input"
                inputMode="decimal"
                placeholder={inr(endAum[i + 1])}
                value={field(`t${fy}`, a.target[i])}
                onChange={(e) => editNullable(`t${fy}`, e.target.value, (n) => setA({ target: a.target.map((x, j) => (j === i ? n : x)) }))}
              />
            </label>
          ))}
      </div>
      <div className="aa-controls" style={{ paddingTop: 0 }}>
        {coInputs.map(([k, label]) => (
          <label key={k} className="aa-field">
            {name} {label.charAt(0).toLowerCase() + label.slice(1)}
            <input className="aa-input ms-in" inputMode="decimal" value={field(`a${cur}${k}`, co[k])} onChange={(e) => edit(`a${cur}${k}`, e.target.value, setCo(k))} />
          </label>
        ))}
      </div>
      <div className="ms-wrap">
        <table className="ms-t">
          <thead>
            <tr>
              <th scope="col"></th>
              {years.map((y) => (
                <th key={y.label} scope="col" className={y.est ? "qp-est" : ""}>
                  {y.label}
                  {y.sub && (
                    <>
                      <br />
                      <small>{y.sub}</small>
                    </>
                  )}
                </th>
              ))}
              <th scope="col">
                CAGR
                <br />
                <small>
                  {fy27.label.replace("E", "")}–FY{ANNUAL_YEARS[ANNUAL_YEARS.length - 1]}
                </small>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, fn, val, cls]) => {
              const g = val ? cagr(val) : null;
              return (
                <tr key={label} className={cls === "ms-strong" ? "ms-strong" : ""}>
                  <th scope="row">{label}</th>
                  {years.map((y) => (
                    <td key={y.label} className={`${y.est ? "qp-est" : ""} ${cls === "ms-yield" ? "ms-yield" : ""}`}>
                      {fn(y)}
                    </td>
                  ))}
                  <td>{g == null ? "" : `${g >= 0 ? "+" : ""}${(g * 100).toFixed(1)}%`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
        {a.method === "nifty" && (
          <>
            End-March AUM = today&apos;s NIFTY-linked {basis === "tot" ? "AUM (equity + hybrid + solution + others)" : basisUnit} ₹{inr(eqNow)} Cr × (NIFTY 50 level ÷ today&apos;s {inr(nNow)}) × (1 +
            net inflows) per year{basis === "tot" && <>, plus today&apos;s debt AUM ₹{inr(debtNow)} Cr × (1 + debt growth) per year</>}. Blank NIFTY levels = today +{NIFTY_AUTO * 100}% a year
            (as of {fmtShort(asOf)}).{" "}
          </>
        )}
        {a.method === "growth" && <>Year-average AUM = {fy27.label}&apos;s average × (1 + growth) per year. </>}
        {fc.yieldPath.use && <>MF yield FY28E–FY30E = {fy27.label} yield × the forward yield path from the Yields tab (category yields and mix). </>}
        {a.method === "target" && (
          <>
            End-March AUM as typed (blank = +{TARGET_AUTO * 100}% a year from the Q4 FY27E average, ₹{inr(q4Aum)} Cr), on the dashboard&apos;s {basisUnit} basis.{" "}
          </>
        )}
        {a.method !== "growth" && "Year-average AUM = mean of the opening and closing end-March levels. "}
        From {fy27.label}: market share moves by the pp change a year, the MF yield by the % change a year (compounded); MF revenue = average AUM × share × yield;
        other revenue and opex grow at their rates.
        {below && ` Other income and interest stay at ${fy27.label}'s level; depreciation grows at its rate; tax ${fc.taxPct[cur]}% (Quarter Predictor input); EPS on ${inr(shares, 2)} Cr shares.`}{" "}
        All inputs here are saved for everyone with Save. The Valuation Model takes FY28E–FY30E PAT and revenue from the simple AUM growth method
        ({a.growth}% a year), whichever method is shown here.
      </p>
    </section>
  );
}
