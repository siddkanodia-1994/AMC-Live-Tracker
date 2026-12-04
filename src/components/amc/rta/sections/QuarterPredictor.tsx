/* eslint-disable react/no-unescaped-entities -- port: verbatim from rta-live-aum-tracker (no lint config there; these rules postdate it); left unchanged so it behaves exactly as the old site. */
"use client";
import { yieldRatios } from "@/lib/rta/yields";
import { useMemo, useState, type ReactNode } from "react";
import type { AumRow, Basis, Joined } from "@/lib/rta/data";
import { parseForecast, type AumMethod, type Forecast, type SavedForecast } from "@/lib/rta/forecast";
import type { SavedMarketShare } from "@/lib/rta/marketShare";
import { QUARTERLY_SOURCE, RTAS, type RtaKey } from "@/lib/rta/quarterly";
import { quarterModel, type Col } from "@/lib/rta/projection";
import { fmtShort, inr } from "@/lib/rta/stats";
import { Band } from "../ui";
import AnnualPredictor from "./AnnualPredictor";

export default function QuarterPredictor({
  all,
  aumRows,
  niftyNow,
  basis,
  basisUnit,
  company,
  marketShare,
  forecast,
  onSaved,
}: {
  all: Joined[];
  aumRows: AumRow[];
  niftyNow: number;
  basis: Basis;
  basisUnit: string;
  company: string;
  marketShare: SavedMarketShare;
  forecast: SavedForecast;
  onSaved: (f: SavedForecast) => void;
}) {
  const cur: RtaKey = company === "KFINTECH" ? "KFINTECH" : "CAMS";
  const name = RTAS.find((r) => r.key === cur)!.name;

  // Assumptions: working copy; Save stores them for everyone.
  const [fc, setFc] = useState<Forecast>(forecast);
  const [txt, setTxt] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const valid = parseForecast(fc);
  const dirty = JSON.stringify(valid) !== JSON.stringify(parseForecast(forecast));
  const field = (k: string, v: number | null) => txt[k] ?? (v == null ? "" : String(v));
  const edit = (k: string, v: string, set: (n: number) => Forecast) => {
    setTxt((t) => ({ ...t, [k]: v }));
    setMsg(null);
    const n = Number(v.replace(/,/g, ""));
    if (v.trim() !== "" && Number.isFinite(n)) setFc(set(n));
  };
  const editNullable = (k: string, v: string, set: (n: number | null) => Forecast) => {
    setTxt((t) => ({ ...t, [k]: v }));
    setMsg(null);
    const n = Number(v.replace(/,/g, ""));
    if (v.trim() === "") setFc(set(null));
    else if (Number.isFinite(n) && n > 0) setFc(set(n));
  };
  const setMethod = (m: AumMethod) => {
    setMsg(null);
    setFc((f) => ({ ...f, annual: { ...f.annual, method: m } }));
  };
  async function save() {
    setSaving(true);
    setMsg(null);
    try {
      const r = await fetch("/api/rta/forecast", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fc) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Save failed");
      onSaved(j as SavedForecast);
      setTxt({});
      setMsg("Saved for everyone");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  const model = useMemo(() => quarterModel(all, cur, fc, marketShare), [all, cur, fc, marketShare]);

  const { proj, curQs, fyPrev, fyCur, lastQ, lastYield } = model;
  const cols: Col[] = [...(fyPrev ? [fyPrev] : []), ...curQs, ...proj.map((p) => p.col), ...(fyCur ? [fyCur] : [])];
  const yieldOf = (c: Col) => (c.aum ? ((c.mf * (c.key.startsWith("FY") ? 1 : 4)) / (c.aum * c.share)) * 1e4 : null);
  const pct = (v: number | null | undefined) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`);
  const yoy = (f: (c: Col) => number | null) => {
    if (!fyPrev || !fyCur) return null;
    const a = f(fyPrev), b = f(fyCur);
    return a && b != null ? b / a - 1 : null;
  };
  const star = (c: Col, v: ReactNode) => (c.opexEst ? <>{v}*</> : v);
  type Row = [string, (c: Col) => ReactNode, ((c: Col) => number | null) | null, string?];
  const rows: Row[] = [
    [`Industry ${basisUnit}, avg (₹ Cr)`, (c) => inr(c.aum), (c) => c.aum],
    [`${name} market share`, (c) => pct(c.share), null],
    ["AUM serviced, avg (₹ Cr)", (c) => inr(c.aum == null ? null : c.aum * c.share), (c) => (c.aum == null ? null : c.aum * c.share)],
    ["MF yield (bps, annualised)", (c) => yieldOf(c)?.toFixed(2) ?? "—", null, "ms-yield"],
    [cur === "CAMS" ? "Asset-based MF revenue" : "MF Solutions revenue", (c) => inr(c.mf, 1), (c) => c.mf],
    [cur === "CAMS" ? "Non-asset MF + non-MF revenue" : "Issuer + International revenue", (c) => inr(c.other, 1), (c) => c.other],
    ["Total revenue", (c) => inr(c.total, 1), (c) => c.total, "ms-strong"],
    ["Opex (excl. depreciation)", (c) => star(c, inr(c.opex, 1)), (c) => c.opex],
    ["EBITDA", (c) => star(c, inr(c.ebitda, 1)), (c) => c.ebitda, "ms-strong"],
    ["EBITDA margin", (c) => star(c, pct(c.ebitda == null ? null : c.ebitda / c.total)), null],
    ...(true
      ? ([
          ["Other income", (c) => inr(c.oi, 1), (c) => c.oi],
          ["Interest", (c) => inr(c.int, 1), (c) => c.int],
          ["Depreciation", (c) => inr(c.dep, 1), (c) => c.dep],
          ["Profit before tax", (c) => inr(c.pbt, 1), (c) => c.pbt, "ms-strong"],
          ["Tax rate", (c) => pct(c.pbt && c.pat != null ? 1 - c.pat / c.pbt : null), null],
          ["PAT", (c) => inr(c.pat, 1), (c) => c.pat, "ms-strong"],
          ["PAT margin", (c) => pct(c.pat == null ? null : c.pat / c.total), null],
          ["EPS (₹)", (c) => inr(c.eps, 2), (c) => c.eps, "ms-strong"],
        ] as Row[])
      : []),
  ];

  const q3 = proj[0];
  const savedAtTxt = forecast.savedAt
    ? new Date(forecast.savedAt).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : null;
  const inputs: [string, string, number, (n: number) => Forecast][] = [
    ["aum", "Industry AUM growth from today (% p.a.)", fc.aumGrowth, (n) => ({ ...fc, aumGrowth: n })],
    ...(fc.yieldPath.use ? [] : ([["yc", "MF yield change per quarter (%)", fc.yieldChgQ, (n: number) => ({ ...fc, yieldChgQ: n })]] as [string, string, number, (n: number) => Forecast][])),
    [`og${cur}`, `${name} other revenue growth per quarter (%)`, fc.otherGrowthQ[cur], (n) => ({ ...fc, otherGrowthQ: { ...fc.otherGrowthQ, [cur]: n } })],
    [`xg${cur}`, `${name} opex growth Q3 → Q4 (%)`, fc.opexGrowthQ[cur], (n) => ({ ...fc, opexGrowthQ: { ...fc.opexGrowthQ, [cur]: n } })],
    ...(true
      ? ([
          [`dep${cur}`, "Depreciation (₹ Cr a year)", fc.depY[cur], (n: number) => ({ ...fc, depY: { ...fc.depY, [cur]: n } })],
          [`oi${cur}`, "Other income (₹ Cr a quarter)", fc.otherIncQ[cur], (n: number) => ({ ...fc, otherIncQ: { ...fc.otherIncQ, [cur]: n } })],
          [`int${cur}`, "Interest (₹ Cr a quarter)", fc.interestQ[cur], (n: number) => ({ ...fc, interestQ: { ...fc.interestQ, [cur]: n } })],
          [`tax${cur}`, "Tax rate (%)", fc.taxPct[cur], (n: number) => ({ ...fc, taxPct: { ...fc.taxPct, [cur]: n } })],
        ] as [string, string, number, (n: number) => Forecast][])
      : []),
  ];

  const saveBar = (
    <span className="vm-savebar">
      <span className="vm-savenote">{msg ?? (!valid ? "Check the inputs" : dirty ? "Unsaved changes" : savedAtTxt ? `Saved for everyone · ${savedAtTxt}` : "Default inputs")}</span>
      <button type="button" className="vm-savebtn" disabled={!dirty || !valid || saving} onClick={save}>
        {saving ? "Saving..." : "Save"}
      </button>
    </span>
  );

  return (
    <div className="aa-stack">
      <section className="pl-panel" aria-label="Quarter predictor">
        <Band title={`${name} · ${q3.col.label.replace("E", "")}, ${proj[1].col.label.replace("E", "")} and ${fyCur?.label ?? "FY"}`} unit="₹ Cr · actual quarters from the file, estimates from today's AUM">
          {saveBar}
        </Band>
        <div className="aa-controls">
          {inputs.map(([k, label, v, set]) => (
            <label key={k} className="aa-field">
              {label}
              <input className="aa-input ms-in" inputMode="decimal" value={field(k, v)} onChange={(e) => edit(k, e.target.value, set)} />
            </label>
          ))}
          <label className="aa-field">
            Market share · opex a quarter
            <input
              className="aa-input"
              readOnly
              aria-readonly
              tabIndex={-1}
              style={{ background: "transparent", minWidth: 0, width: "11rem" }}
              value={`${(model.share * 100).toFixed(1)}% · ₹${inr(model.opexQ, 1)} Cr`}
            />
          </label>
        </div>
        <p className="aa-note" style={{ padding: "0 12px 8px" }}>
          <b>{q3.col.label.replace("E", "")} so far:</b> {q3.actualN} sessions to {fmtShort(model.lastRow.d)}, average industry {basisUnit} ₹{inr(q3.actualAvg)} Cr;{" "}
          {q3.futureN} more sessions projected from today&apos;s ₹{inr(model.lastRow.aum)} Cr at {fc.aumGrowth}% a year. Starting MF yield = {lastQ.q} actual{" "}
          {lastYield?.toFixed(2) ?? "—"} bps, then{" "}
          {fc.yieldPath.use
            ? `${((Math.pow(yieldRatios(cur, fc.yieldPath[cur])[1], 1 / 4) - 1) * 100).toFixed(2)}% a quarter (forward yield path, Yields tab).`
            : `${fc.yieldChgQ}% a quarter.`}
        </p>
        <div className="ms-wrap">
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col"></th>
                {cols.map((c) => (
                  <th key={c.key} scope="col" className={c.est ? "qp-est" : ""}>
                    {c.label}
                    <br />
                    <small>{c.sub}</small>
                  </th>
                ))}
                {fyPrev && fyCur && <th scope="col">YoY</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, fn, val, cls]) => {
                const g = val ? yoy(val) : null;
                return (
                  <tr key={label} className={cls === "ms-strong" ? "ms-strong" : ""}>
                    <th scope="row">{label}</th>
                    {cols.map((c) => (
                      <td key={c.key} className={`${c.est ? "qp-est" : ""} ${cls === "ms-yield" ? "ms-yield" : ""}`}>
                        {fn(c)}
                      </td>
                    ))}
                    {fyPrev && fyCur && <td>{g == null ? "" : `${g >= 0 ? "+" : ""}${(g * 100).toFixed(1)}%`}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
          Shaded columns are estimates. Estimated quarters: MF revenue = average industry {basisUnit} × market share × MF yield ÷ 4; other revenue = {lastQ.q}{" "}
          × (1 + growth) per quarter; opex = the latest reported quarter's opex ({lastQ.q}, ₹{inr(model.opexQ, 1)}{" "}Cr; Q4 grows by the opex growth).
          {
            ` PBT = EBITDA + other income − interest − depreciation (a quarter of the yearly figure); PAT = PBT × (1 − tax); EPS = PAT ÷ ${inr(model.shares, 2)} Cr shares (Sep-26 PAT ÷ EPS). Reported other income to EPS are ${name}'s consolidated quarterly results.`} {fyCur?.label ?? "FY"}{" "}= the two reported
          quarters + the two estimates. Market share is edited and saved in the AUM Predictor tab; the inputs above are saved here for everyone.
          Industry AUM follows the AUM switch at the top. Actuals from {QUARTERLY_SOURCE}.

        </p>
      </section>
      {fyCur && (
        <AnnualPredictor
          cur={cur}
          name={name}
          basis={basis}
          basisUnit={basisUnit}
          aumRows={aumRows}
          niftyNow={niftyNow}
          fy26={fyPrev}
          fy27={fyCur}
          q4Aum={proj[1].col.aum}
          shares={model.shares}
          fc={fc}
          field={field}
          edit={edit}
          editNullable={editNullable}
          setMethod={setMethod}
          saveBar={saveBar}
        />
      )}
    </div>
  );
}
