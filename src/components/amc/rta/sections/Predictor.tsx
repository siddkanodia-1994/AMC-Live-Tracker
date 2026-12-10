"use client";
import { useMemo, useState, type ReactNode } from "react";
import type { Joined } from "@/lib/rta/data";
import { computeFit, type FitSettings } from "@/lib/rta/fit";
import { inr, mean } from "@/lib/rta/stats";
import { usePersisted } from "@/lib/rta/persist";
import { parseMarketShare, shareOf, type MarketShare, type SavedMarketShare } from "@/lib/rta/marketShare";
import { mfRev, otherRev, QUARTERLY_SOURCE, QUARTERS, quarterMonths, RTAS } from "@/lib/rta/quarterly";
import { Band, Chg, Kv } from "../ui";

const STARTS = [
  { v: 0, l: "Last close (0D)" },
  { v: 5, l: "5D avg" },
  { v: 10, l: "10D avg" },
  { v: 15, l: "15D avg" },
  { v: 20, l: "20D avg" },
];

export default function Predictor({
  all,
  s,
  basisUnit,
  company,
  marketShare,
  onShareSaved,
}: {
  all: Joined[];
  s: FitSettings;
  basisUnit: string;
  company: string;
  marketShare: SavedMarketShare;
  onShareSaved: (m: SavedMarketShare) => void;
}) {
  // Same range as the Ratio / Regression toolbar, but a 45D-avg AUM line (as in the AMC tracker).
  const fit = useMemo(() => computeFit(all, { ...s, ma: 45 }), [all, s]);
  const [start, setStart] = usePersisted<number>("predictor.start", 0);
  const aums = all.map((r) => r.aum);
  const startAum = start === 0 ? aums[aums.length - 1] : mean(aums.slice(-start));
  const [input, setInput] = useState<string | null>(null);
  const [saved, setSaved] = usePersisted<number | null>("predictor.default", null);
  const [yieldBasis, setYieldBasis] = usePersisted<"q" | "ttm">("predictor.yieldBasis", "q");

  // Market share (CAMS typed, KFintech = 100 − CAMS), TTM MF revenue and quarterly opex: working copy, Save stores it for everyone.
  const [ms, setMs] = useState<MarketShare>(marketShare);
  const [txt, setTxt] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [msMsg, setMsMsg] = useState<string | null>(null);
  const field = (k: string, v: number) => txt[k] ?? String(v);
  const edit = (k: string, v: string, set: (n: number) => MarketShare) => {
    setTxt((t) => ({ ...t, [k]: v }));
    setMsMsg(null);
    const n = Number(v.replace(/,/g, ""));
    if (v.trim() !== "" && Number.isFinite(n)) setMs(set(n));
  };
  const valid = parseMarketShare(ms);
  const dirty = JSON.stringify(valid) !== JSON.stringify(parseMarketShare(marketShare));
  async function saveShare() {
    setSaving(true);
    setMsMsg(null);
    try {
      const r = await fetch("/api/rta/market-share", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ms) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Save failed");
      onShareSaved(j as SavedMarketShare);
      setTxt({});
      setMsMsg("Saved for everyone");
    } catch (e) {
      setMsMsg(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  // TTM average industry AUM: mean of the daily modelled AUM over the last 365 days (sessions only).
  const lastD = all[all.length - 1]?.d;
  const yearAgo = lastD ? new Date(Date.parse(lastD + "T00:00:00Z") - 365 * 86400000).toISOString().slice(0, 10) : "";
  const ttm = all.filter((r) => r.d > yearAgo);
  const ttmAvg = mean(ttm.map((r) => r.aum));
  const rows = RTAS.map((c) => {
    const sh = shareOf(ms, c.key);
    const serviced = ttmAvg * sh;
    const rev = ms.rev[c.key];
    return { ...c, sh, serviced, rev, yieldBps: serviced > 0 ? (rev / serviced) * 1e4 : null };
  });
  const cur = (RTAS.find((r) => r.key === company) ?? RTAS[0]).key;
  const mine = rows.find((r) => r.key === cur)!;

  // Quarterly history: quarter-average industry AUM (same basis as the dashboard) × that quarter's share → annualised MF yield.
  const hist = useMemo(
    () =>
      QUARTERS.map((q) => {
        const months = quarterMonths(q.end);
        const inQ = all.filter((r) => months.includes(r.d.slice(0, 7)));
        const avg = inQ.length ? mean(inQ.map((r) => r.aum)) : null;
        const sh = (cur === "CAMS" ? q.camsShare : 100 - q.camsShare) / 100;
        const serviced = avg == null ? null : avg * sh;
        const mf = mfRev(q, cur);
        return { q, avg, sh, serviced, mf, other: otherRev(q, cur), yieldBps: serviced ? ((mf * 4) / serviced) * 1e4 : null };
      }),
    [all, cur],
  );
  const lastQ = hist[hist.length - 1];
  const yieldUsed = yieldBasis === "q" ? lastQ?.yieldBps ?? null : mine.yieldBps;
  const otherAnnual = lastQ ? lastQ.other * 4 : 0;
  const opexAnnual = ms.opexQ[cur] * 4;
  const earnings = (aum: number) => {
    if (yieldUsed == null) return null;
    const mf = (aum * mine.sh * yieldUsed) / 1e4;
    const revenue = mf + otherAnnual;
    const ebitda = revenue - opexAnnual;
    return { mf, revenue, ebitda, margin: revenue > 0 ? ebitda / revenue : null };
  };

  if (!fit) return null;
  const typed = input != null ? Number(input.replace(/,/g, "")) : null;
  const used = typed && isFinite(typed) ? typed : saved ?? startAum;
  const target = fit.a + fit.b * used;
  const liveAum = aums[aums.length - 1];
  const implied = fit.a + fit.b * liveAum;
  const outside = (x: number) => x < fit.aumMin || x > fit.aumMax;
  const rangeTxt = `₹${inr(fit.aumMin)}–₹${inr(fit.aumMax)} Cr`;
  const e = earnings(used);
  const otherLbl = cur === "CAMS" ? "non-asset MF + non-MF" : "issuer solutions + international";
  const pct = (v: number | null | undefined) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`);
  const savedAtTxt = marketShare.savedAt
    ? new Date(marketShare.savedAt).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : null;

  const histRows: [string, (h: (typeof hist)[number]) => ReactNode, string?][] =
    cur === "CAMS"
      ? [
          [`Industry ${basisUnit}, quarter avg (₹ Cr)`, (h) => inr(h.avg)],
          ["CAMS market share", (h) => pct(h.sh)],
          ["AUM serviced (₹ Cr)", (h) => inr(h.serviced)],
          ["Asset-based MF revenue", (h) => inr(h.mf, 1)],
          ["MF yield (bps, annualised)", (h) => h.yieldBps?.toFixed(2) ?? "—", "ms-yield"],
          ["Non-asset MF revenue", (h) => inr(h.q.CAMS.mfNonAsset, 1)],
          ["Non-MF revenue", (h) => inr(h.q.CAMS.nonMf, 1)],
          ["Total revenue", (h) => inr(h.q.CAMS.total, 1), "ms-strong"],
          ["Opex (excl. depreciation)", (h) => inr(h.q.CAMS.opex, 1)],
          ["EBITDA", (h) => inr(h.q.CAMS.ebitda, 1), "ms-strong"],
          ["EBITDA margin", (h) => pct(h.q.CAMS.ebitda / h.q.CAMS.total)],
        ]
      : [
          [`Industry ${basisUnit}, quarter avg (₹ Cr)`, (h) => inr(h.avg)],
          ["KFintech market share (100 − CAMS)", (h) => pct(h.sh)],
          ["AUM serviced (₹ Cr)", (h) => inr(h.serviced)],
          ["MF Solutions revenue", (h) => inr(h.mf, 1)],
          ["MF yield (bps, annualised)", (h) => h.yieldBps?.toFixed(2) ?? "—", "ms-yield"],
          ["Issuer Solutions revenue", (h) => inr(h.q.KFINTECH.issuer, 1)],
          ["International revenue", (h) => inr(h.q.KFINTECH.intl, 1)],
          ["Total revenue", (h) => inr(h.q.KFINTECH.total, 1), "ms-strong"],
          ["Segment PBIT (after depreciation)", (h) => inr(h.q.KFINTECH.pbit, 1)],
          ["PAT", (h) => inr(h.q.KFINTECH.pat, 1), "ms-strong"],
        ];

  return (
    <div className="aa-stack">
      <section className="pl-panel" aria-label="AUM what-if">
        <Band title="AUM what-if" unit="₹ per share · 45D-avg regression line" />
        <div className="aa-controls">
          <label className="aa-field">
            Starting AUM
            <select
              className="aa-select"
              value={start}
              onChange={(e) => {
                setStart(Number(e.target.value));
                setInput(null);
                setSaved(null);
              }}
            >
              {STARTS.map((o) => (
                <option key={o.v} value={o.v}>
                  {o.l}
                </option>
              ))}
            </select>
          </label>
          <label className="aa-field">
            Input industry {basisUnit}{" "}(₹ Cr)
            <input className="aa-input" inputMode="decimal" value={input ?? inr(used)} onChange={(e) => setInput(e.target.value)} />
          </label>
          <button type="button" className="aa-btn" onClick={() => setSaved(used)}>
            Save as default
          </button>
        </div>
        <Kv
          rows={[
            ["AUM used (₹ Cr)", inr(used)],
            ["Target price", `₹${inr(target, 2)}`],
            ["Last close", `₹${inr(fit.priceNow, 2)}`],
            ["Upside", <Chg key="u" v={target / fit.priceNow - 1} />],
          ]}
        />
        {outside(used) && <p className="aa-warn">Outside the fitted range ({rangeTxt}): the line is extrapolated here.</p>}
      </section>

      <section className="pl-panel" aria-label="EBITDA at this AUM">
        <Band title={`${mine.name} EBITDA at this AUM`} unit="₹ Cr a year · run-rate" />
        <div className="aa-controls">
          <label className="aa-field">
            MF yield used
            <select className="aa-select" value={yieldBasis} onChange={(e) => setYieldBasis(e.target.value as "q" | "ttm")}>
              <option value="q">Latest quarter ({lastQ?.q.q}) · {lastQ?.yieldBps?.toFixed(2) ?? "—"} bps</option>
              <option value="ttm">TTM blended · {mine.yieldBps?.toFixed(2) ?? "—"} bps</option>
            </select>
          </label>
        </div>
        <Kv
          rows={[
            [`AUM serviced at ${(mine.sh * 100).toFixed(1)}% share`, inr(used * mine.sh)],
            [`MF revenue at ${yieldUsed?.toFixed(2) ?? "—"} bps`, inr(e?.mf)],
            [`Other revenue (${otherLbl}, ${lastQ?.q.q} × 4)`, inr(otherAnnual)],
            ["Total revenue", inr(e?.revenue)],
            [`Opex (₹${inr(ms.opexQ[cur], 1)} Cr a quarter × 4)`, inr(opexAnnual)],
            ["EBITDA", <b key="e">{inr(e?.ebitda)}</b>],
            ["EBITDA margin", pct(e?.margin)],
          ]}
        />
        <p className="aa-note" style={{ padding: "0 12px 12px" }}>
          Only MF revenue moves with the AUM input. Other revenue is held at the latest quarter&apos;s run-rate and opex at the quarterly input below, so
          EBITDA moves more than revenue (operating leverage).
        </p>
      </section>

      <section className="pl-panel" aria-label="Market share and blended yield">
        <Band title="Market share · blended yield · opex" unit={`TTM MF revenue ÷ (TTM avg industry ${basisUnit} × market share)`}>
          <span className="vm-savebar">
            <span className="vm-savenote">
              {msMsg ?? (!valid ? "Check the inputs" : dirty ? "Unsaved changes" : savedAtTxt ? `Saved for everyone · ${savedAtTxt}` : "Default inputs")}
            </span>
            <button type="button" className="vm-savebtn" disabled={!dirty || !valid || saving} onClick={saveShare}>
              {saving ? "Saving..." : "Save"}
            </button>
          </span>
        </Band>
        <div className="aa-controls">
          <label className="aa-field">
            CAMS market share (%)
            <input
              className="aa-input ms-in"
              inputMode="decimal"
              value={field("share", ms.camsShare)}
              onChange={(e) => edit("share", e.target.value, (n) => ({ ...ms, camsShare: n }))}
            />
          </label>
          <label className="aa-field">
            KFintech market share (%)
            <input className="aa-input ms-in" value={(100 - ms.camsShare).toFixed(1)} readOnly aria-readonly tabIndex={-1} style={{ background: "transparent" }} />
          </label>
          {RTAS.map((c) => (
            <label key={c.key} className="aa-field">
              {c.name}{" "}TTM MF revenue (₹ Cr)
              <input
                className="aa-input ms-in"
                inputMode="decimal"
                value={field(c.key, ms.rev[c.key])}
                onChange={(e) => edit(c.key, e.target.value, (n) => ({ ...ms, rev: { ...ms.rev, [c.key]: n } }))}
              />
            </label>
          ))}
          {RTAS.map((c) => (
            <label key={`o${c.key}`} className="aa-field">
              {c.name}{" "}opex a quarter (₹ Cr)
              <input
                className="aa-input ms-in"
                inputMode="decimal"
                value={field(`o${c.key}`, ms.opexQ[c.key])}
                onChange={(e) => edit(`o${c.key}`, e.target.value, (n) => ({ ...ms, opexQ: { ...ms.opexQ, [c.key]: n } }))}
              />
            </label>
          ))}
        </div>
        <div className="ms-wrap">
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col">RTA</th>
                <th scope="col">Market share</th>
                <th scope="col">TTM avg industry AUM (₹ Cr)</th>
                <th scope="col">AUM serviced (₹ Cr)</th>
                <th scope="col">TTM MF revenue (₹ Cr)</th>
                <th scope="col">Blended yield (bps)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={r.key === cur ? "is-cur" : ""}>
                  <th scope="row">{r.name}</th>
                  <td>{(r.sh * 100).toFixed(1)}%</td>
                  <td>{inr(ttmAvg)}</td>
                  <td>{inr(r.serviced)}</td>
                  <td>{inr(r.rev, 1)}</td>
                  <td className="ms-yield">{r.yieldBps == null ? "—" : r.yieldBps.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
          TTM average = mean of the daily modelled industry {basisUnit} over the last 365 days ({ttm.length} sessions, {ttm[0]?.d ?? "—"} to {lastD ?? "—"}); it
          follows the AUM switch at the top. Total includes liquid and overnight funds (with the rest of debt); it leaves out nothing AMFI counts except domestic fund of funds. TTM MF revenue is
          CAMS&apos;s asset-based MF revenue and KFintech&apos;s MF Solutions revenue (last four quarters). Type the CAMS share; KFintech is 100 − CAMS.{" "}
          <b>Save</b>{" "}stores the share, revenues and opex for everyone.
        </p>
      </section>

      <section className="pl-panel" aria-label="Quarterly MF yield">
        <Band title={`${mine.name} · quarterly MF yield and P&L`} unit="₹ Cr · yield = quarterly MF revenue × 4 ÷ AUM serviced" />
        <div className="ms-wrap">
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col">Quarter</th>
                {hist.map((h) => (
                  <th key={h.q.q} scope="col">
                    {h.q.q}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {histRows.map(([label, fn, cls]) => (
                <tr key={label} className={cls === "ms-strong" ? "ms-strong" : ""}>
                  <th scope="row">{label}</th>
                  {hist.map((h) => (
                    <td key={h.q.q} className={cls === "ms-yield" ? "ms-yield" : ""}>
                      {fn(h)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
          From {QUARTERLY_SOURCE}{" "}(quarter-end columns; Mar-25 = Q4 FY25). Market share per quarter is CAMS&apos;s from that file; KFintech is 100 − CAMS.
          Industry AUM is the average of this dashboard&apos;s daily modelled {basisUnit}{" "}in each quarter, so the yield is on the same base as the AUM input
          above.
          {cur === "KFINTECH" && " The file has no quarterly EBITDA for KFintech (segment results are after depreciation), so PBIT and PAT are shown."}
        </p>
      </section>

      <section className="pl-panel" aria-label="Live fair value">
        <Band title="Latest fair value" unit="₹ per share · latest AUM on the 45D-avg regression line" />
        <Kv
          rows={[
            ["Latest AUM (₹ Cr)", inr(liveAum)],
            ["Implied price", `₹${inr(implied, 2)}`],
            ["Last close", `₹${inr(fit.priceNow, 2)}`],
            ["Gap (implied vs price)", <Chg key="g" v={implied / fit.priceNow - 1} />],
          ]}
        />
        {outside(liveAum) && <p className="aa-warn">Latest AUM is outside the fitted range ({rangeTxt}): the line is extrapolated here.</p>}
      </section>
    </div>
  );
}
