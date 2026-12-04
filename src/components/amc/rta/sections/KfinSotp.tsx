"use client";
import { useState } from "react";
import { BUILD_YEARS, intlTtm, type Build, type BuildDefaults, type BuildIn, type N4 } from "@/lib/rta/kfinBuild";
import type { KfinSotp } from "@/lib/rta/sotp";
import { fmtShort, inr } from "@/lib/rta/stats";
import { Band, Chg } from "../ui";

// KFintech SOTP build on the Valuation tab: India (MF RTA + Issuer) from AUM growth × yield compression and India opex;
// International as a static revenue line growing at a set rate, valued on EV / Sales; then the sum of the parts.
type Tab = "aum" | "opex" | "intl";
const TABS: { v: Tab; l: string }[] = [
  { v: "aum", l: "AUM growth & yield compression" },
  { v: "opex", l: "India opex" },
  { v: "intl", l: "International + valuation" },
];
const pct = (v: number, dp = 1) => `${(v * 100).toFixed(dp)}%`;
const num = (v: string): number | null => {
  const n = Number(v.replace(/,/g, ""));
  return v.trim() === "" || !isFinite(n) ? null : n;
};

export default function KfinSotpPanel({
  sotp,
  inputs,
  setInputs,
  defs,
  build,
  year,
  shares,
  cmp,
  pe,
  disc,
  discTxt,
  dirty,
}: {
  sotp: KfinSotp | null;
  inputs: BuildIn;
  setInputs: (f: (b: BuildIn) => BuildIn) => void;
  defs: BuildDefaults;
  build: Build;
  year: number;
  shares: number;
  cmp: number;
  pe: number[]; // India P/E Bear / Base / Bull
  disc: (v: number) => number;
  discTxt: string;
  dirty: boolean;
}) {
  const [tab, setTab] = useState<Tab>("aum");
  const fy = `FY${year}`;
  const k = BUILD_YEARS.indexOf(year as 27);
  const y = build.years[k], iy = build.intl[k];

  const set4 = (key: "aumG" | "yieldC" | "opexG" | "da", j: number, v: string) =>
    setInputs((b) => ({ ...b, [key]: b[key].map((x, i) => (i === j ? num(v) : x)) as N4 }));
  const in4 = (key: "aumG" | "yieldC" | "opexG" | "da", label: string) =>
    BUILD_YEARS.map((fyx, j) => (
      <td key={fyx} className="vs-in">
        <input
          className={`vm-in ${inputs[key][j] == null ? "is-band" : ""}`}
          inputMode="decimal"
          aria-label={`${label} FY${fyx}`}
          placeholder={String(defs[key][j])}
          value={inputs[key][j] ?? ""}
          onChange={(e) => set4(key, j, e.target.value)}
        />
      </td>
    ));
  const single = (key: "tax" | "netCash" | "intlBase", label: string, def: number) => (
    <input
      className={`vm-in ${inputs[key] == null ? "is-band" : ""}`}
      inputMode="decimal"
      aria-label={label}
      placeholder={String(def)}
      value={inputs[key] ?? ""}
      onChange={(e) => setInputs((b) => ({ ...b, [key]: num(e.target.value) }))}
    />
  );
  const fixed = (key: "intlG" | "intlEvs", label: string) => (
    <input
      className="vm-in"
      inputMode="decimal"
      aria-label={label}
      value={inputs[key]}
      onChange={(e) => setInputs((b) => ({ ...b, [key]: num(e.target.value) ?? 0 }))}
    />
  );
  const row = (label: string, cells: React.ReactNode[], base: React.ReactNode = "", strong = false) => (
    <tr className={strong ? "ms-strong" : undefined}>
      <th scope="row">{label}</th>
      <td>{base}</td>
      {cells.map((c, i) => (typeof c === "string" ? <td key={i} className={BUILD_YEARS[i] === year ? "is-cur" : undefined}>{c}</td> : <td key={i}>{c}</td>))}
    </tr>
  );
  const yrs = build.years;
  const head = (
    <thead>
      <tr>
        <th scope="col">₹ Cr</th>
        <th scope="col">TTM Sep-26</th>
        {BUILD_YEARS.map((f) => (
          <th key={f} scope="col" className={f === year ? "is-cur" : ""}>
            FY{f}E
          </th>
        ))}
      </tr>
    </thead>
  );

  // Sum of the parts for the target year, Bear / Base / Bull on the India P/E
  const india = pe.map((x) => y.pat * x);
  const equity = india.map((v) => v + build.netCash + iy.value);
  const perShare = equity.map((v) => v / shares);
  const at27 = perShare.map(disc);
  const synced = sotp?.syncedAt ? fmtShort(sotp.syncedAt.slice(0, 10)) : null;
  const wb = sotp?.values;

  return (
    <section className="pl-panel vm" aria-label="KFintech SOTP" style={{ marginBottom: 16 }}>
      <Band title="KFintech · sum of the parts" unit={`India (MF RTA + Issuer) + International · ${fy}E · ₹ Cr`}>
        <span className="vm-savebar">
          <span className="vm-savenote">{dirty ? "Unsaved changes · Save at the top" : "Saved with the Valuation inputs"}</span>
        </span>
      </Band>
      <div className="vm-yearbar">
        <div className="vm-seg" role="group" aria-label="SOTP section">
          {TABS.map((t) => (
            <button key={t.v} type="button" aria-pressed={tab === t.v} onClick={() => setTab(t.v)}>
              {t.l}
            </button>
          ))}
        </div>
        <span className="vm-yearnote">
          {fy}E India PAT ₹{inr(y.pat)} Cr · International value ₹{inr(iy.value)} Cr · SOTP Base FY27 ₹{inr(at27[1])} ({at27[1] >= cmp ? "+" : ""}{pct(at27[1] / cmp - 1)}{" "}vs CMP)
        </span>
      </div>

      {tab === "aum" && (
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t">
            {head}
            <tbody>
              <tr>
                <th scope="row">AUM growth (% a year)</th>
                <td />
                {in4("aumG", "AUM growth")}
              </tr>
              <tr>
                <th scope="row">Yield compression (% a year)</th>
                <td />
                {in4("yieldC", "Yield compression")}
              </tr>
              {row("India revenue growth", yrs.map((r) => pct(r.revG)))}
              {row("India revenue (MF RTA + Issuer)", yrs.map((r) => inr(r.rev)), inr(defs.rev0), true)}
              {row("EBITDA", yrs.map((r) => inr(r.ebitda)), inr(defs.rev0 - defs.opex0))}
              {row("India PAT", yrs.map((r) => inr(r.pat)), sotp?.inputs ? inr(sotp.inputs.ttmCorePatCr) : "", true)}
            </tbody>
          </table>
          <p className="aa-note" style={{ padding: "8px 0 4px" }}>
            India revenue = previous year × (1 + AUM growth) × (1 − yield compression). It applies to the whole India line (MF RTA and Issuer), as in the
            workbook. FY27E runs from TTM Sep-26, so it is about half a year of growth. Grey defaults: {defs.yieldC[0]}% yield compression a year, with AUM
            growth backed out so revenue matches the workbook&apos;s +{defs.aumG.map((g, i) => pct((1 + g / 100) * (1 - defs.yieldC[i] / 100) - 1)).join(" / +")}.
            Type to override; clear a cell to go back.
          </p>
        </div>
      )}

      {tab === "opex" && (
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t">
            {head}
            <tbody>
              {row("India revenue", yrs.map((r) => inr(r.rev)), inr(defs.rev0))}
              <tr>
                <th scope="row">India opex increase (% a year)</th>
                <td />
                {in4("opexG", "India opex increase")}
              </tr>
              {row("India opex (excl. D&A)", yrs.map((r) => inr(r.opex)), inr(defs.opex0), true)}
              {row("EBITDA", yrs.map((r) => inr(r.ebitda)), inr(defs.rev0 - defs.opex0), true)}
              {row("EBITDA margin", yrs.map((r) => pct(r.margin)), pct((defs.rev0 - defs.opex0) / defs.rev0))}
              <tr>
                <th scope="row">D&amp;A</th>
                <td>{sotp?.inputs ? inr(sotp.inputs.ttmDaCr) : ""}</td>
                {in4("da", "D&A")}
              </tr>
              {row("PBT", yrs.map((r) => inr(r.pbt)))}
              <tr>
                <th scope="row">Tax rate (%)</th>
                <td className="vs-in">{single("tax", "Tax rate", defs.tax)}</td>
                <td colSpan={4} />
              </tr>
              {row("India PAT", yrs.map((r) => inr(r.pat)), sotp?.inputs ? inr(sotp.inputs.ttmCorePatCr) : "", true)}
              {row("India EPS (₹)", yrs.map((r) => inr(r.pat / shares, 2)))}
            </tbody>
          </table>
          <p className="aa-note" style={{ padding: "8px 0 4px" }}>
            India opex (excl. D&amp;A) TTM Sep-26 ₹{inr(defs.opex0)}{" "}Cr, grown at the increase each year. No other income or international in India PAT.
            Grey defaults are the workbook&apos;s.
          </p>
        </div>
      )}

      {tab === "intl" && (
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t">
            {head}
            <tbody>
              <tr>
                <th scope="row">International revenue base (₹ Cr)</th>
                <td className="vs-in">{single("intlBase", "International revenue TTM", defs.intlBase)}</td>
                <td colSpan={4} style={{ textAlign: "left", color: "var(--pl-color-text-muted)", fontSize: 11 }}>
                  reported, four quarters to {intlTtm().to}: Ascent, SEA, GIFT and other international
                </td>
              </tr>
              <tr>
                <th scope="row">Growth (% a year)</th>
                <td className="vs-in">{fixed("intlG", "International growth")}</td>
                <td colSpan={4} />
              </tr>
              <tr>
                <th scope="row">EV / Sales (x)</th>
                <td className="vs-in">{fixed("intlEvs", "International EV / Sales")}</td>
                <td colSpan={4} />
              </tr>
              {row("International revenue", build.intl.map((r) => inr(r.rev)), inr(build.intlBase))}
              {row("International value", build.intl.map((r) => inr(r.value)), "", true)}
            </tbody>
          </table>
          <table className="vs-t" style={{ marginTop: 12 }}>
            <thead>
              <tr>
                <th scope="col">
                  {fy}E · CMP ₹{inr(cmp)}
                </th>
                <th scope="col" className="vs-bear">
                  Bear
                </th>
                <th scope="col" className="vs-base">
                  Base
                </th>
                <th scope="col" className="vs-bull">
                  Bull
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">India PAT (₹ Cr)</th>
                {pe.map((_, i) => (
                  <td key={i}>{inr(y.pat)}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">India P/E (x) · set in Target Price</th>
                {pe.map((x, i) => (
                  <td key={i}>{x.toFixed(1)}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">India value</th>
                {india.map((v, i) => (
                  <td key={i}>{inr(v)}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">+ International value</th>
                {pe.map((_, i) => (
                  <td key={i}>{inr(iy.value)}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">+ Net cash</th>
                {pe.map((_, i) => (
                  <td key={i} className={i === 1 ? "vs-in" : undefined}>
                    {i === 1 ? single("netCash", "Net cash", defs.netCash) : inr(build.netCash)}
                  </td>
                ))}
              </tr>
              <tr className="vs-strong">
                <th scope="row">Equity value</th>
                {equity.map((v, i) => (
                  <td key={i}>{inr(v)}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">Per share {fy} (÷ {inr(shares, 2)} Cr)</th>
                {perShare.map((v, i) => (
                  <td key={i}>{inr(v)}</td>
                ))}
              </tr>
              <tr className="vs-strong">
                <th scope="row">Target price FY27 ({discTxt})</th>
                {at27.map((v, i) => (
                  <td key={i}>{inr(v)}</td>
                ))}
              </tr>
              <tr className="vs-up">
                <th scope="row">Upside</th>
                {at27.map((v, i) => (
                  <td key={i}>
                    <Chg v={v / cmp - 1} />
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">of which International (₹ / share, FY27)</th>
                {pe.map((_, i) => (
                  <td key={i}>{inr(disc(iy.value / shares))}</td>
                ))}
              </tr>
            </tbody>
          </table>
          <p className="aa-note" style={{ padding: "8px 0 4px" }}>
            International is a static revenue line: TTM to Sep-26 × (1 + growth)<sup>0.5</sup>{" "}for FY27E, then a full year each, × EV / Sales. The 3x
            default is a placeholder; set it to your view. Net cash ₹{inr(defs.netCash)}{" "}Cr is the workbook placeholder (other long-term liabilities were ₹814
            Cr at FY26, possibly debt-like). The Target Price table carries India as the &quot;India P/E&quot; method and International as the ++ line.
          </p>
        </div>
      )}

      {wb && (
        <p className="aa-note" style={{ padding: "4px 12px 12px" }}>
          Workbook check ({sotp?.source.sheet}, revision {sotp?.source.revision ?? "—"}, synced {synced ?? "—"}): core PAT FY28 ₹{inr(wb.KFin_CorePAT_FY28)}{" "}Cr /
          FY29 ₹{inr(wb.KFin_CorePAT_FY29)} Cr; this build ₹{inr(yrs[1].pat)} Cr / ₹{inr(yrs[2].pat)} Cr.{" "}
          <a href={sotp!.source.artifact} target="_blank" rel="noreferrer">
            Open the workbook
          </a>
          .
        </p>
      )}
    </section>
  );
}
