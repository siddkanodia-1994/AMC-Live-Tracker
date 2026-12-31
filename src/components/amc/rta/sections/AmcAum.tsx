"use client";
// Ported from saketmehrotratusk/rta-live-aum-tracker @ b4de19d (components/sections/AmcAum.tsx). Changes, all "port:": imports point at src/lib/rta; recharts 3.9 type notes; JSX leading spaces as {" "}.
// AMC-wise Equity AUM: replica of the AMC tracker's Overview table (each AMC's live equity AUM, average
// AUM this quarter vs last, exit AUM growth), grouped by the RTA that services the AMC, plus the RTA-level
// exercise built on it: CAMS / KFintech equity AUM and share, daily and by fiscal quarter.
import { Fragment, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fqLabel, quarterBounds, rtaAmcSeries, rtaOf, type AmcHistory, type RtaAmcSeries } from "@/lib/rta/amcHistory";
import { AMC_RTA } from "@/lib/rta/amcRta";
import type { AumRow } from "@/lib/rta/data";
import { RTAS, type RtaKey } from "@/lib/rta/quarterly";
import { rtaShareFor } from "@/lib/rta/rtaShare";
import { fmtLong, fmtMonYY, fmtShort, fq, fy, inr, mean, pct, rangeStart, type Range } from "@/lib/rta/stats";
import { Band, Chg, Info, RangeButtons } from "../ui";
import AumLedger from "./AumLedger";

const btnOn = "rounded-md bg-foreground px-2 py-1 text-xs text-background";
const btnOff = "rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground";
const LBL = "text-[10px] font-bold tracking-wide text-muted-foreground uppercase";
const COL = { CAMS: "#1f2a5c", KFINTECH: "#e07b26" } as const;
const SHOW = [10, 20, 0] as const; // 0 = all
type Filter = "ALL" | RtaKey;

interface Metrics {
  live: number;
  d1: number | null; // 1D change
  avgQ: number | null; // average live AUM, quarter to date
  avgP: number | null; // average live AUM, previous quarter
  exit: number | null; // live AUM on the previous quarter's last day
}

/** Metrics of one daily series (aligned to the AMC-wise dates). */
function metrics(v: (number | null)[], dates: string[], q: [string, string], p: [string, string]): Metrics {
  const n = v.length - 1;
  const inQ = (a: string, b: string) => v.filter((x, i) => x != null && dates[i] >= a && dates[i] <= b) as number[];
  const qv = inQ(q[0], q[1]), pv = inQ(p[0], p[1]);
  let exit: number | null = null;
  for (let i = n; i >= 0; i--) if (dates[i] <= p[1] && v[i] != null) {
    exit = v[i];
    break;
  }
  return { live: v[n] ?? 0, d1: v[n] != null && v[n - 1] ? v[n]! / v[n - 1]! - 1 : null, avgQ: qv.length ? mean(qv) : null, avgP: pv.length ? mean(pv) : null, exit };
}
const ratio = (a: number | null, b: number | null) => (a != null && b ? a / b - 1 : null);

export default function AmcAum({ hist, company, both, series, aum }: { hist: AmcHistory | null; company: string; both: boolean; series: RtaAmcSeries | null; aum: AumRow[] }) {
  const cur: RtaKey = company === "KFINTECH" ? "KFINTECH" : "CAMS";
  const curName = RTAS.find((r) => r.key === cur)!.name;
  const shown = both ? RTAS : RTAS.filter((r) => r.key === cur); // the RTA tabs: one RTA, or both with the industry
  const [bothFilter, setFilter] = useState<Filter>("ALL");
  const filter: Filter = both ? bothFilter : cur;
  const [show, setShow] = useState<(typeof SHOW)[number]>(20);
  const [range, setRange] = useState<Range>("Jan-23");
  const [kind, setKind] = useState<"eq" | "tot">("eq");

  // Total AUM, daily: industry = our daily industry AUM (AMFI month-ends, NIFTY 500 / debt-rate in between);
  // CAMS = industry × CAMS reported total AAUM share for the quarter (MOFSL ÷ AMFI); KFintech = industry − CAMS
  const totCalc = useMemo(() => {
    if (!aum.length) return null;
    const rows = aum.map((r) => {
      const c = r.tot * rtaShareFor("CAMS", `${fy(r.d)}-Q${fq(r.d)}`, false);
      return { d: r.d, ind: r.tot, cams: c, kfin: r.tot - c };
    });
    const dates = rows.map((r) => r.d);
    const lastD = dates[dates.length - 1];
    const q = quarterBounds(lastD, 0), p = quarterBounds(lastD, 1);
    const indM = metrics(rows.map((r) => r.ind), dates, q, p);
    const sub: Record<RtaKey, Metrics> = { CAMS: metrics(rows.map((r) => r.cams), dates, q, p), KFINTECH: metrics(rows.map((r) => r.kfin), dates, q, p) };
    return { rows, lastD, indM, sub };
  }, [aum]);

  const calc = useMemo(() => {
    if (!hist || !series) return null;
    const dates = hist.dates.slice(hist.amcFrom);
    const lastD = dates[dates.length - 1];
    const q = quarterBounds(lastD, 0), p = quarterBounds(lastD, 1);
    const ind = hist.industry.slice(hist.amcFrom);
    const indM = metrics(ind, dates, q, p);
    const amcs = hist.amcs.map((a) => ({ ...a, rta: rtaOf(a.slug), conf: AMC_RTA[a.slug]?.confidence ?? null, m: metrics(a.live, dates, q, p) }));
    const sumBy = (k: RtaKey | null) => dates.map((_, i) => amcs.filter((a) => a.rta === k).reduce((s, a) => s + (a.live[i] ?? 0), 0));
    const camsV = sumBy("CAMS");
    // KFintech = industry − CAMS (market-share rule); unmapped AMCs, if any, sit inside it
    const kfinV = ind.map((x, i) => x - camsV[i]);
    const unm = amcs.filter((a) => !a.rta);
    const sub: Record<RtaKey, Metrics> = { CAMS: metrics(camsV, dates, q, p), KFINTECH: metrics(kfinV, dates, q, p) };
    const cams = rtaAmcSeries(hist, "CAMS");
    return { dates, lastD, q, p, indM, amcs, sub, unm, cams };
  }, [hist, series]);

  if (!hist || !series || !calc) {
    return <p className="aa-note">No AMC-wise history yet: it is read from the AMC Live AUM Tracker&apos;s public history after the 17:00 IST daily job (or Admin → AMC pull).</p>;
  }
  const { dates, lastD, q, p, indM, amcs, sub, unm, cams } = calc;
  const qLbl = fqLabel(lastD), pLbl = fqLabel(p[1]);
  const isTot = kind === "tot" && !!totCalc;
  const hInd = isTot ? totCalc!.indM : indM, hSub = isTot ? totCalc!.sub : sub, hLastD = isTot ? totCalc!.lastD : lastD;
  const listed = amcs.filter((a) => filter === "ALL" || a.rta === filter).sort((a, b) => b.m.live - a.m.live);
  const rows = show === 0 ? listed : listed.slice(0, show);
  const nQ = dates.filter((d) => d >= q[0]).length;

  const shareKey: RtaKey = both ? "CAMS" : cur, shareName = RTAS.find((r) => r.key === shareKey)!.name;
  // Daily RTA share (CAMS when both are shown): AMC-wise vs reported (equity AAUM, MOFSL) for the chart
  const shareRows = cams.rows
    .filter((r) => r.bottomUp)
    .map((r) => ({ d: r.d, bu: (shareKey === "CAMS" ? r.share : 1 - r.share) * 100, rep: rtaShareFor(shareKey, `${fy(r.d)}-Q${fq(r.d)}`, true) * 100 }));
  // This RTA's equity AUM (₹ lakh Cr), spliced series
  const start = rangeStart(series.rows[series.rows.length - 1].d, range);
  const aumRows = cams.rows.filter((r) => !start || r.d >= start).map((r) => ({ d: r.d, CAMS: r.v / 1e5, KFINTECH: (r.ind - r.v) / 1e5, bu: r.bottomUp }));
  const step = Math.max(1, Math.round(aumRows.length / 14));
  const ticks = aumRows.filter((_, i) => i % step === 0).map((r) => r.d);

  // Fiscal-quarter ledger, both RTAs (spliced before the AMC-wise history)
  const byQ = new Map<string, { ind: number[]; cams: number[]; bu: number }>();
  for (const r of cams.rows) {
    const k = `${fy(r.d)}-${fq(r.d)}`;
    const e = byQ.get(k) ?? byQ.set(k, { ind: [], cams: [], bu: 0 }).get(k)!;
    e.ind.push(r.ind);
    e.cams.push(r.v);
    if (r.bottomUp) e.bu++;
  }
  const qKeys = [...byQ.keys()].sort();
  const qRows = qKeys
    .map((k, i) => {
      const e = byQ.get(k)!, pe = i > 0 ? byQ.get(qKeys[i - 1])! : null;
      const ind = mean(e.ind), c = mean(e.cams), kf = ind - c;
      const pInd = pe ? mean(pe.ind) : null, pc = pe ? mean(pe.cams) : null;
      const [y, qq] = k.split("-");
      const partial = k === qKeys[qKeys.length - 1];
      return {
        k,
        l: `Q${qq}FY${y.slice(2)}${partial ? ` (QTD, ${e.ind.length} days)` : ""}`,
        ind,
        c,
        kf,
        indQ: ratio(ind, pInd),
        cQ: ratio(c, pc),
        kQ: pInd != null && pc != null ? ratio(kf, pInd - pc) : null,
        share: c / ind,
        src: e.bu === e.ind.length ? "AMC-wise" : e.bu === 0 ? "Industry × share" : "Mixed",
      };
    })
    .reverse();

  const subRow = (k: RtaKey | "IND", m: Metrics, name: string, n: number) => (
    <tr key={k} className="ms-strong">
      <th scope="row">{name}</th>
      <td>{n}</td>
      <td>{inr(m.avgQ)}</td>
      <td>{inr(m.avgP)}</td>
      <td>
        <Chg v={ratio(m.avgQ, m.avgP)} dp={2} />
      </td>
      <td>{inr(m.live)}</td>
      <td>
        <Chg v={m.d1} dp={2} />
      </td>
      <td>{inr(m.exit)}</td>
      <td>
        <Chg v={ratio(m.live, m.exit)} dp={2} />
      </td>
      <td className="ms-yield">{pct(m.live / indM.live)}</td>
    </tr>
  );

  return (
    <div className="aa-stack">
      <div className="aa-reused">
        <div className="space-y-3 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <div role="group" aria-label="AMC-wise AUM kind" style={{ display: "inline-flex", gap: 4, marginBottom: 8 }}>
                {(
                  [
                    ["tot", "Total"],
                    ["eq", "Equity"],
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} type="button" className={kind === k ? btnOn : btnOff} aria-pressed={kind === k} onClick={() => setKind(k)}>
                    {l}
                  </button>
                ))}
              </div>
              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {both ? "Industry" : curName} {isTot ? `total AUM · ${fmtLong(hLastD)}` : `equity AUM · AMC-wise · ${fmtLong(lastD)}`}
              </p>
              <p className="font-mono text-2xl font-semibold tabular-nums">₹{inr((both ? hInd : hSub[cur]).live)} Cr</p>
            </div>
            <p className="text-xs text-muted-foreground">
              {shown.map((r) => {
                const g = ratio(hSub[r.key].avgQ, hSub[r.key].avgP);
                return (
                  <span key={r.key} style={{ marginRight: 14 }}>
                    <b style={{ color: COL[r.key] }}>{r.name}</b> {both ? `₹${inr(hSub[r.key].live)} Cr · ` : ""}{pct(hSub[r.key].live / hInd.live)}{both ? "" : " of industry"} · {fqLabel(hLastD)} avg{" "}
                    <b style={{ color: (g ?? 0) >= 0 ? "#137333" : "#b3261e" }}>{pct(g)}</b>{" "}QoQ
                  </span>
                );
              })}
              <span>{isTot ? "CAMS = industry × reported total AUM share (MOFSL ÷ AMFI, latest reported quarter after Q2 FY27)" : `synced ${new Date(hist.syncedAt).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}`}</span>
            </p>
          </div>
          {isTot ? <p className="text-xs text-muted-foreground">The AMC-by-AMC table and the RTA chart further down stay on equity AUM: the AMC tracker publishes equity AUM only.</p> : null}
        </div>
      </div>

      {isTot && totCalc ? (
        <AumLedger
          kind="total"
          source="industry: daily industry AUM on AMFI month-ends; CAMS = industry × CAMS reported total AAUM share for the quarter (MOFSL ÷ AMFI, latest reported quarter after that); KFintech = industry − CAMS"
          series={[
            { key: "IND", title: "Industry", color: "#333", rows: totCalc.rows.map((r) => ({ d: r.d, v: r.ind })) },
            { key: "CAMS", title: "CAMS", color: COL.CAMS, rows: totCalc.rows.map((r) => ({ d: r.d, v: r.cams })), note: "Industry total × CAMS reported total AAUM share for the quarter." },
            { key: "KFINTECH", title: "KFintech", color: COL.KFINTECH, rows: totCalc.rows.map((r) => ({ d: r.d, v: r.kfin })), note: "Industry − CAMS." },
          ].filter((x) => both || x.key === cur)}
        />
      ) : (
        <AumLedger
          series={[
            { key: "IND", title: "Industry", color: "#333", rows: cams.rows.map((r) => ({ d: r.d, v: r.ind })) },
            { key: "CAMS", title: "CAMS", color: COL.CAMS, rows: cams.rows.map((r) => ({ d: r.d, v: r.v })), note: `Before ${fmtLong(cams.from)}: industry × CAMS reported equity share × ${cams.k.toFixed(3)} (no AMC-wise data).` },
            { key: "KFINTECH", title: "KFintech", color: COL.KFINTECH, rows: cams.rows.map((r) => ({ d: r.d, v: r.ind - r.v })), note: "Industry − CAMS." },
          ].filter((x) => both || x.key === cur)}
        />
      )}

      <section className="pl-panel" aria-label="Equity AUM by AMC">
        <Band title={both ? "Equity AUM by AMC" : `Equity AUM by AMC · ${curName}`} unit={`₹ Cr · live equity AUM (holdings × prices) of ${both ? amcs.length : listed.length} AMCs · ${qLbl} to date = ${fmtShort(q[0])} – ${fmtShort(lastD)} (${nQ} days)`} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1" style={{ padding: "10px 12px 0" }}>
          {both && <div className="flex items-center gap-1" role="group" aria-label="RTA filter">
            <span className={LBL} style={{ marginRight: 4 }}>RTA</span>
            {(["ALL", "CAMS", "KFINTECH"] as Filter[]).map((f) => (
              <button key={f} type="button" className={filter === f ? btnOn : btnOff} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {f === "ALL" ? "All" : RTAS.find((r) => r.key === f)!.name}
              </button>
            ))}
          </div>}
          <div className="flex items-center gap-1" role="group" aria-label="Show">
            <span className={LBL} style={{ marginRight: 4 }}>Show</span>
            {SHOW.map((n) => (
              <button key={n} type="button" className={show === n ? btnOn : btnOff} aria-pressed={show === n} onClick={() => setShow(n)}>
                {n === 0 ? "All" : `Top ${n}`}
              </button>
            ))}
          </div>
        </div>
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col">AMC</th>
                <th scope="col">RTA</th>
                <th scope="col">Avg live AUM {qLbl} (to {fmtShort(lastD)})</th>
                <th scope="col">Avg AUM {pLbl}</th>
                <th scope="col">Avg AUM QoQ</th>
                <th scope="col">Live AUM {fmtShort(lastD)}</th>
                <th scope="col">1D</th>
                <th scope="col">Exit AUM {fmtShort(p[1])}</th>
                <th scope="col">Since exit</th>
                <th scope="col">Share of industry</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.slug}>
                  <th scope="row">{a.name}</th>
                  <td style={{ color: a.rta ? COL[a.rta] : undefined }}>
                    {a.rta ? RTAS.find((r) => r.key === a.rta)!.name : "Not mapped"}
                    {a.conf === "medium" && <span title={AMC_RTA[a.slug]?.note}> *</span>}
                  </td>
                  <td>{inr(a.m.avgQ)}</td>
                  <td>{inr(a.m.avgP)}</td>
                  <td>
                    <Chg v={ratio(a.m.avgQ, a.m.avgP)} dp={2} />
                  </td>
                  <td>{inr(a.m.live)}</td>
                  <td>
                    <Chg v={a.m.d1} dp={2} />
                  </td>
                  <td>{inr(a.m.exit)}</td>
                  <td>
                    <Chg v={ratio(a.m.live, a.m.exit)} dp={2} />
                  </td>
                  <td className="ms-yield">{pct(a.m.live / indM.live, 2)}</td>
                </tr>
              ))}
              {(filter === "ALL" ? RTAS : RTAS.filter((r) => r.key === filter)).map((r) =>
                subRow(r.key, sub[r.key], `${r.name} total`, amcs.filter((a) => (r.key === "CAMS" ? a.rta === "CAMS" : a.rta !== "CAMS")).length),
              )}
              {both && subRow("IND", indM, "Industry total", amcs.length)}
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
          From the AMC Live AUM Tracker&apos;s public AUM history (read-only, daily at 17:00 IST), the same figures as its Overview tab: live equity AUM =
          each AMC&apos;s disclosed holdings repriced daily. Average AUM = mean of the daily live AUM in the quarter; exit AUM = live AUM on the
          quarter&apos;s last day. The tracker&apos;s Overview also counts today&apos;s intraday value, and by default folds Nippon India&apos;s Gold + Silver ETF AUM into its row
          (about ₹70,000 Cr); the history here has neither, so Nippon India and the industry total read lower than there. RTA per AMC:
          AMFI member pages (AMC Mapping section); * = SIF, assumed on its parent AMC&apos;s RTA. KFintech total = industry − CAMS (market-share rule)
          {unm.length > 0 ? `; it includes the unmapped ${unm.map((a) => a.name).join(", ")}` : ""}.
        </p>
      </section>

      <section className="pl-panel" aria-label={`${shareName} share of industry equity AUM`}>
        <Band title={`${shareName} share of industry equity AUM`} unit={`% · AMC-wise daily since ${fmtShort(cams.from)} vs reported equity AAUM share (MOFSL, quarterly) · KFintech = 100% − CAMS`}>
          <Info
            label="CAMS share"
            rows={[
              ["AMC-wise", "Equity AUM of the AMCs CAMS services ÷ industry equity AUM (AMC tracker), daily."],
              ["Reported", "CAMS equity AAUM ÷ (CAMS + KFintech equity AAUM), MOFSL result updates; equity there includes hybrid and solution funds."],
              ["Gap", `The two measures differ in definition, not just timing: AMC-wise runs at ${(cams.k * 100).toFixed(1)}% of the reported share on average (k). Before ${fmtShort(cams.from)} the AMC-wise basis uses reported share × k.`],
            ]}
          />
        </Band>
        <div style={{ height: 240, padding: "8px 12px 0" }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={shareRows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="#ccc" vertical={false} />
              <XAxis dataKey="d" tickFormatter={fmtShort} tick={{ fill: "#666", fontSize: 11 }} minTickGap={40} />
              <YAxis tick={{ fill: "#666", fontSize: 11 }} width={44} domain={["auto", "auto"]} tickFormatter={(v) => `${Number(v).toFixed(1)}%`} />
              <Tooltip
                labelFormatter={(l) => fmtLong(String(l))}
                // @ts-expect-error -- port: recharts 3.9 types `value` as ValueType | undefined; the old site's (recharts 2.15) formatter is kept verbatim
                formatter={(v: number, n) => [`${v.toFixed(2)}%`, n === "bu" ? "AMC-wise" : "Reported (equity AAUM)"]}
              />
              <Line dataKey="bu" stroke={COL[shareKey]} strokeWidth={2.5} dot={false} isAnimationActive={false} />
              <Line dataKey="rep" stroke="#4b5563" strokeWidth={1.5} strokeDasharray="6 4" dot={false} type="stepAfter" isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="aa-note" style={{ padding: "4px 12px 12px" }}>
          Solid: AMC-wise (latest {pct(shareRows[shareRows.length - 1]?.bu / 100, 2)}). Dashed: reported equity share (latest {pct(shareRows[shareRows.length - 1]?.rep / 100, 2)}).
        </p>
      </section>

      <section className="pl-panel" aria-label={`${both ? "CAMS and KFintech" : curName} equity AUM, AMC-wise`}>
        <Band title={`${both ? "CAMS and KFintech" : curName} equity AUM, AMC-wise`} unit={`₹ lakh Cr · daily · the "AMC-wise" basis used by Ratio, Regression and Valuation`} />
        <div className="flex flex-wrap items-center gap-1.5" style={{ padding: "10px 12px 0" }}>
          <span className={LBL}>Range</span>
          <RangeButtons value={range} onChange={setRange} label="AMC-wise AUM range" />
        </div>
        <div style={{ height: 260, padding: "8px 12px 0" }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={aumRows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="#ccc" vertical={false} />
              <XAxis dataKey="d" ticks={ticks} tickFormatter={fmtMonYY} tick={{ fill: "#666", fontSize: 11 }} interval={0} />
              <YAxis tick={{ fill: "#666", fontSize: 11 }} width={44} domain={["auto", "auto"]} tickFormatter={(v) => Number(v).toFixed(1)} />
              <Tooltip
                labelFormatter={(l) => fmtLong(String(l))}
                // @ts-expect-error -- port: recharts 3.9 types `value` as ValueType | undefined; the old site's (recharts 2.15) formatter is kept verbatim
                formatter={(v: number, n) => [`₹${v.toFixed(2)} lakh Cr`, `${RTAS.find((r) => r.key === n)?.name ?? ""} equity AUM`]}
              />
              {aumRows.some((r) => !r.bu) && aumRows.some((r) => r.bu) && (
                <ReferenceLine x={series.from} stroke="#999" strokeDasharray="4 4" label={{ value: "AMC-wise from here", fontSize: 11, fill: "#666", position: "insideTopLeft" }} />
              )}
              {shown.map((r) => (
                <Line key={r.key} dataKey={r.key} stroke={COL[r.key]} strokeWidth={2.5} dot={false} isAnimationActive={false} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="aa-note" style={{ padding: "4px 12px 12px" }}>
          From {fmtShort(series.from)}: {both ? "CAMS (blue) = the sum of the AMCs it services, KFintech (orange) = industry − CAMS" : `the sum of the AMCs ${curName} services${cur === "KFINTECH" ? " (industry − CAMS)" : ""}`}. Before: the
          tracker&apos;s industry equity AUM (modelled from month-end AUM on NIFTY 500 moves) × the reported CAMS equity share for the quarter × k ={" "}
          {cams.k.toFixed(3)}{both || cur === "KFINTECH" ? ", KFintech = the remainder" : ""}, so the series joins without a step.
        </p>
      </section>

      <section className="pl-panel" aria-label="Equity AUM by fiscal quarter">
        <Band title="Equity AUM by fiscal quarter" unit="₹ Cr · average of daily AUM · CAMS = AMC-wise sum, KFintech = industry − CAMS" />
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col">Quarter</th>
                {both && (
                  <>
                    <th scope="col">Industry avg</th>
                    <th scope="col">QoQ</th>
                  </>
                )}
                {shown.map((r) => (
                  <Fragment key={r.key}>
                    <th scope="col">{r.name} avg</th>
                    <th scope="col">QoQ</th>
                  </Fragment>
                ))}
                <th scope="col">{shareName} share</th>
                <th scope="col">Basis</th>
              </tr>
            </thead>
            <tbody>
              {qRows.map((r) => (
                <tr key={r.k}>
                  <th scope="row">{r.l}</th>
                  {both && (
                    <>
                      <td>{inr(r.ind)}</td>
                      <td>
                        <Chg v={r.indQ} />
                      </td>
                    </>
                  )}
                  {shown.map((x) => (
                    <Fragment key={x.key}>
                      <td>{inr(x.key === "CAMS" ? r.c : r.kf)}</td>
                      <td>
                        <Chg v={x.key === "CAMS" ? r.cQ : r.kQ} />
                      </td>
                    </Fragment>
                  ))}
                  <td className="ms-yield">{pct(shareKey === "CAMS" ? r.share : 1 - r.share)}</td>
                  <td className="text-muted-foreground">{r.src}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
          The latest quarter is to date and its QoQ compares a part-quarter average with a full one. &quot;Industry × share&quot; quarters use the
          tracker&apos;s modelled industry equity AUM × reported CAMS equity share × k.
        </p>
      </section>
    </div>
  );
}
