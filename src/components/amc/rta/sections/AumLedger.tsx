/* eslint-disable react-hooks/set-state-in-effect -- port: verbatim from rta-live-aum-tracker (no lint config there; these rules postdate it); left unchanged so it behaves exactly as the old site. */
"use client";
// Ported from saketmehrotratusk/rta-live-aum-tracker @ b4de19d (components/sections/AumLedger.tsx). Changes, all "port:": imports point at src/lib/rta; JSX leading spaces as {" "}.
// Equity AUM ledger: the AMC tracker's per-AMC table (daily-average equity AUM by fiscal year, quarter, month
// and trailing days, with YoY / QoQ / MoM / WoW and a projected Q4) built for the industry, CAMS and KFintech.
//
// Every figure is the plain average of the daily equity AUM over the period's trading days in the history.
// Projection (as the tracker does it): the latest day's AUM held flat for every remaining trading day of the
// fiscal year (weekdays less 25 Dec and 26 Jan). A projected quarter = that level; the projected FY = average
// of the actual days so far and the projected days. "vs Proj." = projected next quarter ÷ that quarter − 1.
import { Fragment, useEffect, useMemo, useState } from "react";
import { fq, fy, inr, mean, monthFull, pct } from "@/lib/rta/stats";

export interface LedgerSeries {
  key: string;
  title: string;
  color: string;
  rows: { d: string; v: number }[];
  note?: string;
}

const HOLIDAYS = new Set(["12-25", "01-26"]); // fixed-date market holidays counted out of the projection
const p2 = (n: number) => String(n).padStart(2, "0");
const iso = (x: Date) => `${x.getUTCFullYear()}-${p2(x.getUTCMonth() + 1)}-${p2(x.getUTCDate())}`;
/** Projected trading days after `from` up to and including `to`. */
function futureDays(from: string, to: string): string[] {
  const out: string[] = [];
  const x = new Date(from + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() + 1);
  for (; iso(x) <= to; x.setUTCDate(x.getUTCDate() + 1)) {
    const d = iso(x), w = x.getUTCDay();
    if (w !== 0 && w !== 6 && !HOLIDAYS.has(d.slice(5))) out.push(d);
  }
  return out;
}
const fyEnd = (y: number) => `${y}-03-31`;
const qLbl = (y: number, q: number) => `Q${q} FY ${y}`;
const qOf = (d: string) => `${fy(d)}-${fq(d)}`;
const chg = (a: number | null | undefined, b: number | null | undefined) => (a != null && b ? a / b - 1 : null);
const avgOf = (xs: number[]) => (xs.length ? mean(xs) : null);

const S = {
  wrap: { border: "1px solid #ddd", background: "#fff", minWidth: 0 } as React.CSSProperties,
  head: (c: string) => ({ background: c, color: "#fff", padding: "8px 12px", display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }) as React.CSSProperties,
  bar: { background: "#000", color: "#fff", fontWeight: 600, fontSize: 13, textAlign: "center" } as React.CSSProperties,
  cell: { padding: "6px 10px", borderBottom: "1px solid #eee", fontSize: 13, whiteSpace: "nowrap" } as React.CSSProperties,
  num: { padding: "6px 10px", borderBottom: "1px solid #eee", fontSize: 13, textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" } as React.CSSProperties,
};

function Pc({ v }: { v: number | null }) {
  if (v == null || !isFinite(v)) return <td style={S.num} />;
  const up = v >= 0;
  return (
    <td style={{ ...S.num, textAlign: "center", fontWeight: 600, color: up ? "#137333" : "#b3261e", background: up ? "#d4f3dc" : "#fbdcdc", outline: "1px solid #d9534f", outlineOffset: -1 }}>{pct(v)}</td>
  );
}

interface Row {
  id: string;
  label: string;
  v: number | null;
  c1?: number | null;
  c2?: number | null;
  proj?: boolean;
  muted?: boolean;
  kids?: Row[];
  depth?: number;
}

function build(s: LedgerSeries, project: boolean) {
  const rows = s.rows.filter((r) => Number.isFinite(r.v) && r.v > 0);
  const last = rows[rows.length - 1];
  const L = last.v, curFy = fy(last.d), curQ = fq(last.d);
  const by = <K,>(f: (d: string) => K) => {
    const m = new Map<K, number[]>();
    for (const r of rows) {
      const k = f(r.d);
      (m.get(k) ?? m.set(k, []).get(k)!).push(r.v);
    }
    return m;
  };
  const fyM = by((d) => fy(d)), qM = by(qOf), mM = by((d) => d.slice(0, 7));
  const fyAvg = (y: number) => avgOf(fyM.get(y) ?? []);
  const qAvg = (y: number, q: number) => avgOf(qM.get(`${y}-${q}`) ?? []);
  const mAvg = (m: string) => avgOf(mM.get(m) ?? []);

  // projection: latest level flat to FY end
  const fut = futureDays(last.d, fyEnd(curFy));
  const fyCur = fyM.get(curFy) ?? [];
  const fyProj = fut.length ? (fyCur.reduce((a, b) => a + b, 0) + L * fut.length) / (fyCur.length + fut.length) : null;
  const projQs = [...new Set(fut.map((d) => fq(d)))].filter((q) => q > curQ); // whole quarters still ahead
  const nextProjQ = projQs.length ? L : null;

  const monthsOfQ = (y: number, q: number) => [...mM.keys()].filter((m) => qOf(`${m}-15`) === `${y}-${q}`).sort().reverse();
  const prevM = (m: string) => {
    const [y, mo] = m.split("-").map(Number);
    return mo === 1 ? `${y - 1}-12` : `${y}-${p2(mo - 1)}`;
  };
  const prevQ = (y: number, q: number): [number, number] => (q === 1 ? [y - 1, 4] : [y, q - 1]);
  const mLabel = (m: string) => {
    const mo = Number(m.slice(5, 7));
    return `FY ${fy(`${m}-15`)} ${monthFull(mo - 1)}`;
  };
  const dayRows = (m: string): Row[] =>
    rows
      .filter((r) => r.d.startsWith(m))
      .reverse()
      .map((r, i, a) => ({ id: r.d, label: r.d, v: r.v, c1: a[i + 1] ? r.v / a[i + 1].v - 1 : null, depth: 3 }));
  const mRow = (m: string, depth = 2): Row => ({ id: m, label: mLabel(m), v: mAvg(m), c1: chg(mAvg(m), mAvg(prevM(m))), kids: dayRows(m), depth });
  const qRow = (y: number, q: number, depth = 1): Row => {
    const v = qAvg(y, q);
    return {
      id: `${y}-${q}`,
      label: qLbl(y, q),
      v,
      c1: chg(v, qAvg(...prevQ(y, q))),
      c2: project && nextProjQ != null ? chg(nextProjQ, v) : null,
      kids: monthsOfQ(y, q).map((m) => mRow(m, depth + 1)),
      depth,
    };
  };
  const quartersOfFy = (y: number) => [4, 3, 2, 1].filter((q) => qM.has(`${y}-${q}`)).map((q) => qRow(y, q, 1));

  // FY block
  const fyRows: Row[] = [];
  const fys = [...fyM.keys()].sort((a, b) => b - a);
  const curFyAvg = fyAvg(curFy);
  if (project && fyProj != null) fyRows.push({ id: "fyproj", label: `FY ${curFy} (proj.)`, v: fyProj, c1: chg(fyProj, fyAvg(curFy - 1)), proj: true });
  for (const y of fys.slice(0, 3)) {
    const complete = y !== curFy;
    fyRows.push({ id: `fy${y}`, label: `FY ${y}`, v: fyAvg(y), c1: complete ? chg(fyAvg(y), fyAvg(y - 1)) : null, kids: quartersOfFy(y), muted: !complete && false });
  }

  // Quarter block: projected quarters, then the last five actual
  const qRowsTop: Row[] = [];
  if (project && nextProjQ != null) for (const q of [...projQs].reverse()) qRowsTop.push({ id: `pq${q}`, label: `${qLbl(curFy, q)} (proj.)`, v: L, proj: true });
  const qList: [number, number][] = [];
  let cur: [number, number] = [curFy, curQ];
  for (let i = 0; i < 5; i++) {
    if (qM.has(`${cur[0]}-${cur[1]}`)) qList.push(cur);
    cur = prevQ(...cur);
  }
  qRowsTop.push(...qList.map(([y, q]) => qRow(y, q, 0)));

  // Month block: last three months + trailing 125 days
  const months = [...mM.keys()].sort().reverse().slice(0, 3);
  const vals = rows.map((r) => r.v);
  const tail = (n: number) => avgOf(vals.slice(-n));
  const prev5 = avgOf(vals.slice(-10, -5));
  const n6 = Math.min(125, vals.length);
  const mRows: Row[] = months.map((m) => mRow(m, 0));
  mRows.push({ id: "6m", label: `Avg 6M (${n6} days)`, v: tail(n6), c1: chg(mAvg(months[0]), tail(n6)), muted: true });

  const wRows: Row[] = [
    { id: "l5", label: "Last 5 Days", v: tail(5), c1: chg(tail(5), prev5), c2: chg(tail(5), tail(45)) },
    { id: "p5", label: "Prev 5 Days", v: prev5, muted: true },
    { id: "l20", label: "Last 20 Days", v: tail(20), muted: true },
    { id: "l45", label: "Last 45 Days", v: tail(45), muted: true },
  ];
  return { last, curFy, curFyAvg, fyProj, fyRows, qRowsTop, mRows, wRows };
}

function Lines({ rows, open, toggle }: { rows: Row[]; open: Set<string>; toggle: (id: string) => void }) {
  return (
    <>
      {rows.map((r) => (
        <Fragment key={r.id}>
          <tr style={r.proj ? { borderBottom: "1px dashed #999" } : undefined}>
            <td style={{ ...S.cell, fontWeight: r.muted ? 400 : 600, fontStyle: r.proj ? "italic" : undefined, color: r.muted ? "#666" : undefined, cursor: r.kids?.length ? "pointer" : undefined }} onClick={() => r.kids?.length && toggle(r.id)}>
              <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span>{r.label}</span>
                {r.kids?.length ? <span style={{ color: "#999" }}>{open.has(r.id) ? "▴" : "▾"}</span> : null}
              </span>
            </td>
            <td style={{ ...S.num, fontStyle: r.proj ? "italic" : undefined, color: r.muted || r.proj ? "#555" : undefined }}>{inr(r.v)}</td>
            {r.c1 !== undefined ? <Pc v={r.c1 ?? null} /> : <td style={S.num} />}
            {r.c2 !== undefined ? <Pc v={r.c2 ?? null} /> : <td style={S.num} />}
          </tr>
          {open.has(r.id) && r.kids?.length ? <Sub rows={r.kids} open={open} toggle={toggle} /> : null}
        </Fragment>
      ))}
    </>
  );
}
function Sub({ rows, open, toggle }: { rows: Row[]; open: Set<string>; toggle: (id: string) => void }) {
  return (
    <>
      {rows.map((r) => (
        <Fragment key={r.id}>
          <tr style={{ background: "#fafafa" }}>
            <td style={{ ...S.cell, paddingLeft: 10 + (r.depth ?? 1) * 14, color: "#444", cursor: r.kids?.length ? "pointer" : undefined }} onClick={() => r.kids?.length && toggle(r.id)}>
              <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span>{r.label}</span>
                {r.kids?.length ? <span style={{ color: "#999" }}>{open.has(r.id) ? "▴" : "▾"}</span> : null}
              </span>
            </td>
            <td style={{ ...S.num, color: "#444" }}>{inr(r.v)}</td>
            {r.c1 !== undefined ? <Pc v={r.c1 ?? null} /> : <td style={S.num} />}
            {r.c2 !== undefined ? <Pc v={r.c2 ?? null} /> : <td style={S.num} />}
          </tr>
          {open.has(r.id) && r.kids?.length ? <Sub rows={r.kids} open={open} toggle={toggle} /> : null}
        </Fragment>
      ))}
    </>
  );
}

function Bar({ cols }: { cols: [string, string, string, string] }) {
  return (
    <tr>
      {cols.map((c, i) => (
        <th key={i} style={{ ...S.bar, padding: "7px 10px", borderRight: i < 3 ? "1px solid #333" : undefined }}>
          {c}
        </th>
      ))}
    </tr>
  );
}

function Ledger({ s, project, kind }: { s: LedgerSeries; project: boolean; kind: "equity" | "total" }) {
  const b = useMemo(() => build(s, project), [s, project]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((o) => {
    const n = new Set(o);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  const lsKey = `aumLedger.fy${b.curFy + 1}.${s.key}${kind === "total" ? ".tot" : ""}`;
  const [target, setTarget] = useState<string>("");
  useEffect(() => {
    setTarget(typeof window !== "undefined" ? localStorage.getItem(lsKey) ?? "" : "");
  }, [lsKey]);
  const tNum = Number(target.replace(/,/g, ""));
  const tVal = target && Number.isFinite(tNum) && tNum > 0 ? tNum : null;
  const base = project ? b.fyProj : null;
  return (
    <div style={S.wrap}>
      <div style={S.head(s.color)}>
        <b style={{ fontSize: 13, letterSpacing: 0.4, textTransform: "uppercase" }}>{s.title} {kind} AUM</b>
        <span style={{ fontSize: 12, opacity: 0.85 }}>₹ Cr · daily avg · to {b.last.d}</span>
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
        <colgroup>
          <col style={{ width: "40%" }} />
          <col style={{ width: "24%" }} />
          <col style={{ width: "18%" }} />
          <col style={{ width: "18%" }} />
        </colgroup>
        <tbody>
          <Bar cols={["Financial Year", "Total", "YoY %", ""]} />
          <tr>
            <td style={{ ...S.cell, fontWeight: 600 }}>FY {b.curFy + 1} (target)</td>
            <td style={{ ...S.num, padding: "4px 10px" }}>
              <input
                value={target}
                placeholder="type ₹ Cr"
                inputMode="numeric"
                onChange={(e) => {
                  setTarget(e.target.value);
                  localStorage.setItem(lsKey, e.target.value);
                }}
                style={{ width: "100%", textAlign: "right", border: "1px solid #4a6cf7", padding: "3px 6px", fontSize: 13, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}
              />
            </td>
            <Pc v={tVal != null ? chg(tVal, base ?? b.curFyAvg) : null} />
            <td style={S.num} />
          </tr>
          <Lines rows={b.fyRows} open={open} toggle={toggle} />
          <Bar cols={["Quarter>>", "Val (In Cr)", "QoQ %", project ? "vs Proj." : ""]} />
          <Lines rows={b.qRowsTop} open={open} toggle={toggle} />
          <Bar cols={["Month>>", "Val (In Cr)", "MoM %", ""]} />
          <Lines rows={b.mRows} open={open} toggle={toggle} />
          <Bar cols={["Week>>", "Val (In Cr)", "WoW", "vs 45D"]} />
          <Lines rows={b.wRows} open={open} toggle={toggle} />
        </tbody>
      </table>
      {s.note ? <p style={{ fontSize: 11, color: "#777", padding: "6px 10px", margin: 0 }}>{s.note}</p> : null}
    </div>
  );
}

export default function AumLedger({ series, kind = "equity", source }: { series: LedgerSeries[]; kind?: "equity" | "total"; source?: string }) {
  const Kind = kind === "total" ? "Total" : "Equity";
  const [project, setProject] = useState(true);
  const ok = series.filter((s) => s.rows.length > 10);
  if (!ok.length) return null;
  const last = ok[0].rows[ok[0].rows.length - 1].d;
  const nextQ = fq(last) < 4 ? `Q4 FY ${fy(last)}` : null;
  return (
    <section className="pl-panel" aria-label={`${Kind} AUM ledger`}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{Kind} AUM ledger · {ok.length > 1 ? "industry and by RTA" : ok[0].title} · daily averages</p>
        {nextQ ? (
          <label style={{ fontSize: 13, display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
            <input type="checkbox" checked={project} onChange={(e) => setProject(e.target.checked)} /> Project {nextQ}
          </label>
        ) : null}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 12, maxWidth: ok.length > 1 ? undefined : 760 }}>
        {ok.map((s) => (
          <Ledger key={s.key} s={s} project={project} kind={kind} />
        ))}
      </div>
      <p style={{ fontSize: 11, color: "#777", marginTop: 8 }}>
        Each figure is the average of the daily {kind} AUM over the period ({source ?? "AMC Live AUM Tracker; KFintech = industry − CAMS"}). Projection: the latest day&apos;s AUM held flat for the remaining trading days of the
        fiscal year (weekdays less 25 Dec and 26 Jan); the projected FY averages the actual days with those. vs Proj. = projected next quarter ÷ that quarter − 1; vs 45D = last 5 days ÷ last 45 days − 1;
        Avg 6M row&apos;s % = this month ÷ the 125-day average − 1. Click ▾ to drill into quarters, months and days. The FY target is saved in this browser only.
      </p>
    </section>
  );
}
