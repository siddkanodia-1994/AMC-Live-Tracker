"use client";
import { useMemo, useState } from "react";
import type { RtaKey } from "@/lib/rta/quarterly";
import { BUCKETS, BUCKET_LABEL, FWD_YEARS, YIELD_QUARTERS, forwardYields, mixPct, trendPct, yieldRows } from "@/lib/rta/yields";
import { parseForecast, type SavedForecast, type YieldPath, type YieldPathCo } from "@/lib/rta/forecast";
import { Band, Chg } from "../ui";

// Yields: (1) reported MF yields; (2) category yields mapped to category AUM, bottom-up (AMC by AMC) and by market share,
// averaged, against reported revenue (triangulating the past); (3) a forward view from category yield trends and mix.
const NAME: Record<RtaKey, string> = { CAMS: "CAMS", KFINTECH: "KFintech" };
const b2 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : v.toFixed(2));
const p1 = (v: number) => `${v.toFixed(1)}%`;
const lc = (cr: number) => (cr / 1e5).toFixed(2); // ₹ Cr → ₹ lakh Cr
const num = (s: string) => {
  const t = s.replace(/,/g, "").trim();
  if (t === "" || t === "-") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

function Reported() {
  const cams = useMemo(() => yieldRows("CAMS"), []);
  const kfin = useMemo(() => yieldRows("KFINTECH"), []);
  const rows: [string, (i: number) => number | null, boolean?][] = [
    ["CAMS asset-based", (i) => cams[i].yReported],
    ["CAMS non-asset", (i) => cams[i].yNonAsset],
    ["CAMS blended total MF", (i) => cams[i].yReported + (cams[i].yNonAsset ?? 0), true],
    ["KFintech blended (all MF)", (i) => kfin[i].yReported, true],
  ];
  return (
    <section className="pl-panel" aria-label="Reported MF yields">
      <Band title="Reported MF yields" unit="bps of the RTA's quarterly average AUM, annualised" />
      <div className="ms-wrap" style={{ paddingTop: 10 }}>
        <table className="ms-t">
          <thead>
            <tr>
              <th scope="col">Yield (bps)</th>
              {YIELD_QUARTERS.map((q) => (
                <th key={q.q} scope="col">
                  {q.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([l, f, strong]) => (
              <tr key={l} className={strong ? "ms-strong" : undefined}>
                <th scope="row">{l}</th>
                {YIELD_QUARTERS.map((q, i) => (
                  <td key={q.q}>{b2(f(i))}</td>
                ))}
              </tr>
            ))}
            <tr className="ms-strong">
              <th scope="row">KFintech premium to CAMS total</th>
              {YIELD_QUARTERS.map((q, i) => (
                <td key={q.q}>{p1((kfin[i].yReported / (cams[i].yReported + (cams[i].yNonAsset ?? 0)) - 1) * 100)}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
        Revenue: CAMS asset-based and non-asset-based MF revenue; KFintech MF revenue (it does not split asset and non-asset). AAUM: CAMS as reported (MOFSL);
        KFintech = AMFI industry AAUM − CAMS (Market Share tab).
      </p>
    </section>
  );
}

export default function Yields({ company: c, forecast, onSaved }: { company: RtaKey; forecast: SavedForecast; onSaved: (f: SavedForecast) => void }) {
  const rows = useMemo(() => yieldRows(c), [c]);
  const last = rows[rows.length - 1];

  // forward inputs: saved for everyone with the predictor assumptions (forecast.yieldPath); blank = default
  const [yp, setYp] = useState<YieldPath>(forecast.yieldPath);
  const [text, setText] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const cur: YieldPathCo = yp[c];
  const F = useMemo(() => forwardYields(c, cur), [c, cur]);
  const { defChg, lastMix: lm, naTrend, calib, mixTot } = F;
  const fwd = F.years;
  const setCo = (f: (x: YieldPathCo) => YieldPathCo) => setYp((p) => ({ ...p, [c]: f(p[c]) }));
  const field = (id: string, val: number | null, apply: (v: number | null) => void, placeholder: string, label: string) => (
    <input
      className="vm-in"
      style={{ width: "4.5rem", textAlign: "right" }}
      inputMode="decimal"
      aria-label={label}
      placeholder={placeholder}
      value={text[`${c}:${id}`] ?? (val == null ? "" : String(val))}
      onChange={(e) => {
        setText((t) => ({ ...t, [`${c}:${id}`]: e.target.value }));
        const v = num(e.target.value);
        if (e.target.value.trim() === "" || v != null) apply(v);
      }}
    />
  );
  const dirty = JSON.stringify(yp) !== JSON.stringify(forecast.yieldPath);
  const save = async () => {
    const body = parseForecast({ ...forecast, yieldPath: yp });
    if (!body) return setMsg("Check the inputs");
    setSaving(true);
    setMsg(null);
    try {
      const r = await fetch("/api/rta/forecast", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Save failed");
      onSaved(j as SavedForecast);
      setMsg("Saved for everyone");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };
  const baseTotal = last.yReported + (last.yNonAsset ?? 0);

  return (
    <div className="aa-stack">
      <Reported />

      <section className="pl-panel" aria-label={`${NAME[c]} category yields and AUM mix`}>
        <Band title={`${NAME[c]} · category yields and AUM mix`} unit={`bps · ₹ lakh Cr · ${c === "CAMS" ? "asset-based MF revenue" : "all MF revenue"}`} />
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col">Category</th>
                {rows.map((r) => (
                  <th key={r.q} scope="col">
                    {r.label}
                  </th>
                ))}
                <th scope="col">Trend, % a year</th>
              </tr>
            </thead>
            <tbody>
              <tr className="ss-sum">
                <th scope="row" colSpan={rows.length + 2}>
                  Yield (bps)
                </th>
              </tr>
              {BUCKETS.map((b) => (
                <tr key={`y${b}`}>
                  <th scope="row">{BUCKET_LABEL[b]}</th>
                  {rows.map((r) => (
                    <td key={r.q}>{b2(r.yields[b])}</td>
                  ))}
                  <td>
                    <Chg v={trendPct(rows.map((r) => r.yields[b])) / 100} />
                  </td>
                </tr>
              ))}
              <tr className="ss-sum">
                <th scope="row" colSpan={rows.length + 2}>
                  AUM mix, average of bottom-up and market share (% of {NAME[c]}{" "}AAUM)
                </th>
              </tr>
              {BUCKETS.map((b) => (
                <tr key={`m${b}`}>
                  <th scope="row">{BUCKET_LABEL[b]}</th>
                  {rows.map((r) => (
                    <td key={r.q}>{p1(mixPct(r.avg)[b])}</td>
                  ))}
                  <td />
                </tr>
              ))}
              <tr className="ss-sum">
                <th scope="row" colSpan={rows.length + 2}>
                  Equity share of AAUM by route
                </th>
              </tr>
              <tr>
                <th scope="row">Bottom-up (its AMCs)</th>
                {rows.map((r) => (
                  <td key={r.q}>{p1(mixPct(r.bu).equity)}</td>
                ))}
                <td />
              </tr>
              <tr>
                <th scope="row">Market share (industry mix)</th>
                {rows.map((r) => (
                  <td key={r.q}>{p1(mixPct(r.ms).equity)}</td>
                ))}
                <td />
              </tr>
              <tr>
                <th scope="row">{NAME[c]} AAUM (₹ lakh Cr)</th>
                {rows.map((r) => (
                  <td key={r.q}>{lc(r.aaum)}</td>
                ))}
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="pl-panel" aria-label={`${NAME[c]} triangulation`}>
        <Band title={`${NAME[c]} · triangulating the past`} unit="₹ Cr a quarter · category AUM × category yield vs reported" />
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col">₹ Cr</th>
                {rows.map((r) => (
                  <th key={r.q} scope="col">
                    {r.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Implied, bottom-up (its AMCs&apos; category AUM)</th>
                {rows.map((r) => (
                  <td key={r.q}>{r.revBu.toFixed(1)}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">Implied, market share × industry category AUM</th>
                {rows.map((r) => (
                  <td key={r.q}>{r.revMs.toFixed(1)}</td>
                ))}
              </tr>
              <tr className="ms-strong">
                <th scope="row">Implied, average</th>
                {rows.map((r) => (
                  <td key={r.q}>{r.revAvg.toFixed(1)}</td>
                ))}
              </tr>
              <tr className="ms-strong">
                <th scope="row">Reported ({c === "CAMS" ? "asset-based MF" : "MF"})</th>
                {rows.map((r) => (
                  <td key={r.q}>{r.reported.toFixed(1)}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">Average vs reported</th>
                {rows.map((r) => (
                  <td key={r.q}>
                    <Chg v={r.revAvg / r.reported - 1} />
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">Yield, implied / reported (bps)</th>
                {rows.map((r) => (
                  <td key={r.q}>
                    {b2(r.yImplied)} / {b2(r.yReported)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="nt-body">
          <ol>
            <li>
              <b>Bottom-up</b>{" "}takes AMFI&apos;s quarterly category AAUM for every fund house whose RTA is CAMS (AMC Mapping)
              {c === "KFINTECH" ? "; KFintech is the industry minus CAMS in each category" : ""}. <b>Market share</b> applies{" "}
              {NAME[c]}&apos;s share of industry AAUM ({p1(last.share * 100)} in {last.label}) to the industry&apos;s category AAUM, i.e. assumes {NAME[c]}{" "}has the
              industry&apos;s mix. The two differ because {NAME[c]}&apos;s AMCs are {mixPct(last.bu).equity > mixPct(last.ms).equity ? "more" : "less"}{" "}
              equity-heavy than the industry ({p1(mixPct(last.bu).equity)} vs {p1(mixPct(last.ms).equity)} equity in {last.label}).
            </li>
            <li>
              Each route multiplies category AAUM by the category yields above; the average of the two is within{" "}
              {p1(Math.max(...rows.map((r) => Math.abs(r.revAvg / r.reported - 1) * 100)))}{" "}of reported revenue in every quarter, so the yield sheet and the
              AUM mix explain the reported numbers.
            </li>
            <li>
              Buckets (AMFI categories): equity incl. ELSS; hybrid incl. arbitrage and solution-oriented; debt excl. liquid and overnight; liquid incl.
              overnight; ETF / passives = ETFs, index funds and overseas fund of funds. Source: AMFI average AUM, scheme-wise by category.
            </li>
          </ol>
        </div>
      </section>

      <section className="pl-panel" aria-label={`${NAME[c]} forward yield view`}>
        <Band title={`${NAME[c]} · forward yield view`} unit="bps · from Sep-26 category yields · blank = default">
          <span className="vm-savebar">
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, marginRight: 10 }}>
              <input type="checkbox" checked={yp.use} onChange={(e) => setYp((p) => ({ ...p, use: e.target.checked }))} />{" "}Use in predictors
            </label>
            <button type="button" className="aa-btn" disabled={!dirty || saving} onClick={save}>
              {saving ? "Saving..." : "Save"}
            </button>
            <span className="vm-savenote">{msg ?? (dirty ? "Unsaved changes" : forecast.yieldPath.use ? "Feeding the predictors" : "Not used by the predictors")}</span>
          </span>
        </Band>
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col">Category</th>
                <th scope="col">Sep-26 yield</th>
                <th scope="col">Change, % a year</th>
                <th scope="col">Mix, % of AAUM</th>
                {FWD_YEARS.map((fy) => (
                  <th key={fy} scope="col">
                    FY{fy}E
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {BUCKETS.map((b, i) => (
                <tr key={b}>
                  <th scope="row">{BUCKET_LABEL[b]}</th>
                  <td>{b2(last.yields[b])}</td>
                  <td className="vs-in">
                    {field(`chg${i}`, cur.chg[i], (v) => setCo((x) => ({ ...x, chg: x.chg.map((y, j) => (j === i ? v : y)) })), defChg(b).toFixed(1), `${BUCKET_LABEL[b]} yield change % a year`)}
                  </td>
                  <td className="vs-in">
                    {field(`mix${i}`, cur.mix[i], (v) => setCo((x) => ({ ...x, mix: x.mix.map((y, j) => (j === i ? v : y)) })), lm[b].toFixed(1), `${BUCKET_LABEL[b]} mix %`)}
                  </td>
                  {fwd.map((f) => (
                    <td key={f.fy}>{b2(f.y[b])}</td>
                  ))}
                </tr>
              ))}
              <tr className="ms-strong">
                <th scope="row">{c === "CAMS" ? "Blended asset-based" : "Blended (all MF)"}</th>
                <td>{b2(last.yReported)}</td>
                <td />
                <td>{p1(mixTot)}</td>
                {fwd.map((f) => (
                  <td key={f.fy}>{b2(f.blended)}</td>
                ))}
              </tr>
              {c === "CAMS" && (
                <>
                  <tr>
                    <th scope="row">Non-asset MF</th>
                    <td className="vs-in">{field("na", cur.naBase, (v) => setCo((x) => ({ ...x, naBase: v })), b2(last.yNonAsset), "Non-asset MF yield, bps")}</td>
                    <td className="vs-in">{field("nac", cur.naChg, (v) => setCo((x) => ({ ...x, naChg: v })), naTrend.toFixed(1), "Non-asset MF yield change % a year")}</td>
                    <td />
                    {fwd.map((f) => (
                      <td key={f.fy}>{b2(f.nonAsset)}</td>
                    ))}
                  </tr>
                  <tr className="ms-strong">
                    <th scope="row">Blended total MF</th>
                    <td>{b2(baseTotal)}</td>
                    <td />
                    <td />
                    {fwd.map((f) => (
                      <td key={f.fy}>{b2(f.total)}</td>
                    ))}
                  </tr>
                </>
              )}
              <tr>
                <th scope="row">vs Sep-26 reported</th>
                <td />
                <td />
                <td />
                {fwd.map((f) => (
                  <td key={f.fy}>
                    <Chg v={(c === "CAMS" ? f.total : f.blended) / baseTotal - 1} />
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="nt-body">
          <ol>
            <li>
              Each category&apos;s Sep-26 yield moves by its change % a year; FY yields are read at mid-year (September), so FY27E is the Sep-26 level and
              FY30E is three years on. Defaults: equity and hybrid follow their Jun-25 → Sep-26 trend (telescopic pricing as AMCs grow); debt, liquid and
              ETF / passives are held flat{c === "CAMS" ? "; CAMS non-asset MF follows its own trend" : ""}. Type over any placeholder to change it.
            </li>
            <li>
              The mix defaults to Sep-26 (average of bottom-up and market share) and is re-weighted to 100% if your inputs do not add up. A higher equity
              share lifts the blended yield because equity carries the highest yield. The blended line is scaled by {calib.toFixed(3)}{" "}so that the Sep-26
              mix and yields give exactly the Sep-26 reported {b2(last.yReported)}{" "}bps.
            </li>
            <li>
              With <b>Use in predictors</b>{" "}on (and saved), the Quarter Predictor&apos;s Q3 / Q4 FY27 MF yield moves by the FY27E → FY28E change spread over four
              quarters ({((Math.pow(fwd[1].blended / fwd[0].blended, 1 / 4) - 1) * 100).toFixed(2)}% a quarter), and the Annual Predictor&apos;s FY28E–FY30E MF
              yield is its FY27E yield × this path ({fwd.slice(1).map((f) => `${((f.blended / fwd[0].blended - 1) * 100).toFixed(1)}%`).join(", ")}{" "}vs FY27E). The
              predictors keep their own AUM base, so only the % changes carry over. Saved for everyone with the predictor assumptions.
            </li>
          </ol>
        </div>
      </section>
    </div>
  );
}
