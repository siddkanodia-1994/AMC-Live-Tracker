"use client";
import { useState } from "react";
import { KFIN_PL, QUARTERS } from "@/lib/rta/quarterly";
import { inr } from "@/lib/rta/stats";
import { Band } from "../ui";

// KFintech <> Ascent: deal construct (from the deal slide the user shared) and how it feeds EBITDA / PAT.
const TIMELINE = [
  { when: "April 2025", fy: "Q1 FY26", event: "Signing of definitive agreements", valuation: "", stake: null },
  { when: "~July/August 2025", fy: "Q2 FY26", event: "Closing / immediate investment", valuation: "Enterprise value US$63M", stake: 51.0 },
  { when: "~Q3 CY2028 (year 3)", fy: "Q2 FY29", event: "Follow-on tranche 1", valuation: "Multiple linked to EBITDA achieved in the period", stake: 67.3 },
  { when: "~Q3 CY2029 (year 4)", fy: "Q2 FY30", event: "Follow-on tranche 2", valuation: "Multiple linked to EBITDA achieved in the period", stake: 83.7 },
  { when: "~Q3 CY2030 (year 5)", fy: "Q2 FY31", event: "Follow-on tranche 3", valuation: "Multiple linked to EBITDA achieved in the period", stake: 100.0 },
];

// KFin's economic share of Ascent's profit by fiscal year: each tranche lands around the end of Q2 (September),
// so the year averages the old and new stakes (half a year each).
const STAKE_BY_FY: { fy: number; start: number; end: number; note: string }[] = [
  { fy: 26, start: 51, end: 51, note: "consolidated from closing (~Aug-25)" },
  { fy: 27, start: 51, end: 51, note: "" },
  { fy: 28, start: 51, end: 51, note: "" },
  { fy: 29, start: 51, end: 67.3, note: "tranche 1 ~Sep-28" },
  { fy: 30, start: 67.3, end: 83.7, note: "tranche 2 ~Sep-29" },
  { fy: 31, start: 83.7, end: 100, note: "tranche 3 ~Sep-30" },
  { fy: 32, start: 100, end: 100, note: "fully owned" },
];
const avgStake = (s: { start: number; end: number }) => (s.start + s.end) / 2;

const num = (v: string) => {
  const t = v.replace(/,/g, "").trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

export default function Notes() {
  const [pat, setPat] = useState<string>("");
  const [ebitda, setEbitda] = useState<string>("");
  const [growth, setGrowth] = useState<string>("20");
  const p0 = num(pat), e0 = num(ebitda), g = (num(growth) ?? 0) / 100;
  const kq = QUARTERS.map((q) => ({ q: q.q, end: q.end, intl: q.KFINTECH.intl, total: q.KFINTECH.total, pl: KFIN_PL[q.end] }));

  return (
    <div className="aa-stack">
      <section className="pl-panel" aria-label="KFintech Ascent deal">
        <Band title="KFintech <> Ascent · deal construct and timeline" unit="from the deal presentation" />
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">KFin fiscal quarter</th>
                <th scope="col">Event</th>
                <th scope="col">Valuation</th>
                <th scope="col">KFin&apos;s shareholding</th>
              </tr>
            </thead>
            <tbody>
              {TIMELINE.map((t) => (
                <tr key={t.when}>
                  <th scope="row">{t.when}</th>
                  <td>{t.fy}</td>
                  <td>{t.event}</td>
                  <td>{t.valuation}</td>
                  <td className="ms-yield">{t.stake == null ? "—" : `${t.stake.toFixed(1)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
          KFintech had cash and cash equivalents of ₹570.7 Cr on 31-Dec-2024; the total immediate payout was about ₹300 Cr. The follow-on tranches are priced at a
          multiple of the EBITDA Ascent achieves in each period, so a faster EBITDA ramp makes each later tranche more expensive in cash.
        </p>
      </section>

      <section className="pl-panel" aria-label="How EBITDA and PAT ramp">
        <Band title="How the deal flows into EBITDA and PAT" unit="reading the numbers" />
        <div className="nt-body">
          <ol>
            <li>
              <b>Revenue and EBITDA: one step, at closing.</b>{" "}With 51% (control), KFintech consolidates 100% of Ascent&apos;s revenue, opex and EBITDA from
              closing (~Aug-25). The follow-on tranches don&apos;t change consolidated revenue or EBITDA; from there they grow only with Ascent&apos;s business.
            </li>
            <li>
              <b>PAT to KFintech shareholders ramps with the stake.</b>{" "}Profit attributable to owners = consolidated PAT − non-controlling interest (Ascent&apos;s
              PAT × the minority&apos;s share). The minority falls from 49% to 32.7% (FY29), 16.3% (FY30) and 0% (FY31), so attributable PAT and EPS step up at
              each tranche even if Ascent&apos;s profit stays flat.
            </li>
            <li>
              <b>Cash and other income.</b>{" "}Each tranche is paid in cash at an EBITDA-linked multiple, so treasury balances and the other-income line drop
              around each payment (the ~₹300 Cr upfront payout is a likely reason other income dipped in the Dec-25 quarter).
            </li>
            <li>
              <b>Accounting for the follow-on commitment.</b>{" "}Staged buy-outs like this are often booked as a liability for the expected payout, with changes in
              its estimate going through P&amp;L or equity. Check KFintech&apos;s annual report notes for how it is treated; it can move reported PAT.
            </li>
            <li>
              <b>In this dashboard.</b>{" "}The Quarter and Annual Predictors use KFintech&apos;s reported quarterly net profit and EPS, and project PAT from total
              EBITDA. They don&apos;t model the minority-interest step-down separately; the calculator below sizes it.
            </li>
          </ol>
        </div>
      </section>

      <section className="pl-panel" aria-label="Consolidation step in reported numbers">
        <Band title="The consolidation step in KFintech's reported quarters" unit="₹ Cr" />
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col"></th>
                {kq.map((q) => (
                  <th key={q.end} scope="col" className={q.end === "2025-12" ? "is-cur" : ""}>
                    {q.q}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">International revenue</th>
                {kq.map((q) => (
                  <td key={q.end}>{inr(q.intl, 1)}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">Total revenue</th>
                {kq.map((q) => (
                  <td key={q.end}>{inr(q.total, 1)}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">Opex (excl. depreciation)</th>
                {kq.map((q) => (
                  <td key={q.end}>{inr(q.pl?.opex, 0)}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">Other income</th>
                {kq.map((q) => (
                  <td key={q.end}>{inr(q.pl?.oi, 0)}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">Depreciation</th>
                {kq.map((q) => (
                  <td key={q.end}>{inr(q.pl?.dep, 0)}</td>
                ))}
              </tr>
              <tr className="ms-strong">
                <th scope="row">Net profit</th>
                {kq.map((q) => (
                  <td key={q.end}>{inr(q.pl?.pat, 0)}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
          Dec-25 was the first full quarter with Ascent: international revenue roughly doubled (₹43 Cr → ₹92 Cr), opex rose by about ₹45 Cr, other income turned
          negative after the upfront payout and depreciation stepped up (acquired intangibles). These moves are consistent with the consolidation; the split
          of Ascent&apos;s own numbers isn&apos;t disclosed in this data.
        </p>
      </section>

      <section className="pl-panel" aria-label="Stake ramp calculator">
        <Band title="Attributable profit ramp · illustration" unit="₹ Cr · type Ascent's figures to size the step-ups" />
        <div className="aa-controls">
          <label className="aa-field">
            Ascent PAT, FY27 (₹ Cr)
            <input className="aa-input ms-in" inputMode="decimal" placeholder="e.g. from filings" value={pat} onChange={(e) => setPat(e.target.value)} />
          </label>
          <label className="aa-field">
            Ascent EBITDA, FY27 (₹ Cr)
            <input className="aa-input ms-in" inputMode="decimal" placeholder="optional" value={ebitda} onChange={(e) => setEbitda(e.target.value)} />
          </label>
          <label className="aa-field">
            Ascent growth (% a year)
            <input className="aa-input ms-in" inputMode="decimal" value={growth} onChange={(e) => setGrowth(e.target.value)} />
          </label>
        </div>
        <div className="ms-wrap">
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col"></th>
                {STAKE_BY_FY.map((s) => (
                  <th key={s.fy} scope="col">
                    FY{s.fy}
                    {s.note && (
                      <>
                        <br />
                        <small>{s.note}</small>
                      </>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">KFin stake, year-end</th>
                {STAKE_BY_FY.map((s) => (
                  <td key={s.fy}>{s.end.toFixed(1)}%</td>
                ))}
              </tr>
              <tr className="ms-strong">
                <th scope="row">KFin share of Ascent profit (year average)</th>
                {STAKE_BY_FY.map((s) => (
                  <td key={s.fy} className="ms-yield">
                    {avgStake(s).toFixed(1)}%
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">Minority interest share</th>
                {STAKE_BY_FY.map((s) => (
                  <td key={s.fy}>{(100 - avgStake(s)).toFixed(1)}%</td>
                ))}
              </tr>
              {e0 != null && (
                <tr>
                  <th scope="row">Ascent EBITDA, consolidated at 100%</th>
                  {STAKE_BY_FY.map((s) => (
                    <td key={s.fy}>{s.fy === 26 ? "part year" : inr(e0 * Math.pow(1 + g, s.fy - 27), 1)}</td>
                  ))}
                </tr>
              )}
              {p0 != null && (
                <>
                  <tr>
                    <th scope="row">Ascent PAT (100%)</th>
                    {STAKE_BY_FY.map((s) => (
                      <td key={s.fy}>{s.fy === 26 ? "part year" : inr(p0 * Math.pow(1 + g, s.fy - 27), 1)}</td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">Less: minority interest</th>
                    {STAKE_BY_FY.map((s) => (
                      <td key={s.fy}>{s.fy === 26 ? "" : inr(-p0 * Math.pow(1 + g, s.fy - 27) * (1 - avgStake(s) / 100) || 0, 1)}</td>
                    ))}
                  </tr>
                  <tr className="ms-strong">
                    <th scope="row">Ascent PAT to KFin shareholders</th>
                    {STAKE_BY_FY.map((s) => (
                      <td key={s.fy}>{s.fy === 26 ? "" : inr((p0 * Math.pow(1 + g, s.fy - 27) * avgStake(s)) / 100, 1)}</td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">Uplift vs staying at 51%</th>
                    {STAKE_BY_FY.map((s) => (
                      <td key={s.fy}>{s.fy === 26 ? "" : inr((p0 * Math.pow(1 + g, s.fy - 27) * (avgStake(s) - 51)) / 100, 1)}</td>
                    ))}
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
          Each tranche is assumed to land at the end of Q2 (September) of the fiscal year, so that year gets half a year at each stake. Consolidated revenue and
          EBITDA include 100% of Ascent throughout; only the profit attributable to KFintech shareholders changes with the stake. Figures typed here stay on
          your screen and aren&apos;t saved. The extra cash paid at each tranche (and the lost interest on it) isn&apos;t deducted.
        </p>
      </section>
    </div>
  );
}
