/* eslint-disable react-hooks/immutability -- port: verbatim from rta-live-aum-tracker (no lint config there; this rule postdates it). The flagged memoised fit cache is filled lazily inside its useMemo closure; left unchanged so it behaves exactly as the old site. */
"use client";
// Ported from saketmehrotratusk/rta-live-aum-tracker @ 029e69e (components/sections/IndustrySip.tsx). Changes, all "port:": imports point at src/lib/rta; a recharts 3.9 type note; JSX leading spaces as {" "}.
// Industry SIP (replica of the AMC tracker's Industry SIP section): AMFI monthly SIP contributions,
// equity net flows and bulk flows, YoY with Mean ±1 / ±2 SD bands, the selected RTA's Ratio / PE /
// Growth ÷ PE stacked underneath (Corr / R² vs the flow YoY, with a lead / lag), and a FY / quarter / month ledger.
import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Dataset, Joined } from "@/lib/rta/data";
import { avgSeries, bandStats, fqOf, fyOf, monthLong, monthShort, pairCorr, yoySeries, type FlowKey, type IndustryFlows } from "@/lib/rta/industryFlows";
import { inr, mean, movingAvg, pct, rangeStart, signed, type Range } from "@/lib/rta/stats";
import { BAND_COLORS } from "../charts";
import { Band, Chg, Info, RangeButtons } from "../ui";
import IndustryAumYoy from "./IndustryAumYoy";
import { FitView, type FitPt } from "./PeYoyFit";

const btnOn = "rounded-md bg-foreground px-2 py-1 text-xs text-background";
const btnOff = "rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground";
const LBL = "text-[10px] font-bold tracking-wide text-muted-foreground uppercase";

const CHARTS: { v: FlowKey; l: string; unit: string; n: number }[] = [
  { v: "sip", l: "Industry SIP growth", unit: "Industry SIP", n: 1 },
  { v: "net", l: "Industry net flows growth", unit: "Industry equity net flows", n: 3 },
  { v: "bulk", l: "Bulk flows", unit: "Bulk flows (net flows − SIP)", n: 3 },
];
const AUM_CHART = { v: "aum", l: "Industry AUM YoY growth" } as const; // daily, own controls (IndustryAumYoy)
type Cmp = "ratio" | "pe" | "gpe";
const CMPS: { v: Cmp; l: string }[] = [
  { v: "ratio", l: "Ratio" },
  { v: "pe", l: "PE ratio" },
  { v: "gpe", l: "Growth ÷ PE" },
];
const LEDGER_MONTHS = [12, 24, 36, 0] as const; // 0 = all
const mk = (d: string) => d.slice(0, 7); // month key YYYY-MM

/** Monthly series with Mean ±1 / ±2 SD reference lines. */
function MonthBand({ data, fmt, name }: { data: { m: string; v: number | null }[]; fmt: (v: number) => string; name: string }) {
  const vs = data.map((x) => x.v).filter((v): v is number => v != null);
  if (vs.length < 3) return <p className="aa-note">Not enough months in this range.</p>;
  const { m, s } = bandStats(vs);
  const lo = Math.min(m - 2.2 * s, ...vs), hi = Math.max(m + 2.2 * s, ...vs);
  const step = Math.max(1, Math.round(data.length / 9));
  const ticks = data.filter((_, i) => i % step === 0).map((x) => x.m);
  const lines: [number, string, string, string][] = [
    [2, BAND_COLORS.p2, "8 6", "+2 SD"],
    [1, BAND_COLORS.p1, "8 6", "+1 SD"],
    [0, BAND_COLORS.avg, "", "Mean"],
    [-1, BAND_COLORS.m1, "8 6", "-1 SD"],
    [-2, BAND_COLORS.m2, "8 6", "-2 SD"],
  ];
  return (
    <>
      <div className="w-full" style={{ height: 260 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="#ccc" vertical={false} />
            <XAxis dataKey="m" ticks={ticks} tickFormatter={monthShort} tick={{ fill: "#666", fontSize: 11 }} interval={0} />
            <YAxis tick={{ fill: "#666", fontSize: 11 }} width={56} domain={[lo, hi]} tickFormatter={(v) => fmt(Number(v))} />
            <Tooltip
              contentStyle={{ fontSize: 12, borderRadius: 8 }}
              labelFormatter={(l) => monthLong(String(l))}
              // @ts-expect-error -- port: recharts 3.9 types `value` as ValueType | undefined; the old site's (recharts 2.15) formatter is kept verbatim
              formatter={(v: number) => [fmt(v), name]}
            />
            {lines.map(([k, c, dash]) => (
              <ReferenceLine key={k} y={m + k * s} stroke={c} strokeWidth={k === 0 ? 2 : 1.5} strokeDasharray={dash || undefined} />
            ))}
            <Line dataKey="v" stroke={BAND_COLORS.series} strokeWidth={2.5} dot={false} connectNulls={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {lines.map(([k, c, dash, l]) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className="inline-block w-6 border-t-2" style={{ borderColor: c, borderTopStyle: dash ? "dashed" : "solid" }} />
            {l}
          </span>
        ))}
      </div>
    </>
  );
}

export default function IndustrySip({ flows, ds, all, ma, aumOnly, basisUnit }: { flows: IndustryFlows; ds: Dataset; all: Joined[]; ma: number; aumOnly: boolean; basisUnit: string }) {
  const [pick, setPick] = useState<FlowKey | "aum">("sip");
  const chart: FlowKey = pick === "aum" ? "sip" : pick;
  const [avgN, setAvgN] = useState<Record<FlowKey, number>>({ sip: 1, net: 3, bulk: 3 });
  const [range, setRange] = useState<Range>("3Y");
  const [from, setFrom] = useState<string | null>(null);
  const [view, setView] = useState<"yoy" | "abs">("yoy");
  const [cmp, setCmp] = useState<Set<Cmp>>(new Set(["pe", "gpe"]));
  const [lag, setLag] = useState(0);
  const [ledgerN, setLedgerN] = useState<number>(12);
  const pts = flows.points;
  const n = avgN[chart];
  const meta = CHARTS.find((c) => c.v === chart)!;
  const rta = ds.company.key === "KFINTECH" ? "KFintech" : "CAMS";

  // the RTA's month averages: Ratio (price ÷ n-day AUM avg, the Ratio tab's toolbar) and TTM PE
  const rtaMonths = useMemo(() => {
    const aumMa = movingAvg(all.map((r) => r.aum), ma);
    const pxMa = movingAvg(all.map((r) => r.price), ma);
    const ratio = new Map<string, number[]>();
    all.forEach((r, i) => {
      const a = aumMa[i], p = aumOnly ? r.price : pxMa[i];
      if (a == null || p == null) return;
      const k = mk(r.d);
      (ratio.get(k) ?? ratio.set(k, []).get(k)!).push(p / a);
    });
    const pe = new Map<string, number[]>();
    for (const p of ds.prices) if (p.pe != null) (pe.get(mk(p.d)) ?? pe.set(mk(p.d), []).get(mk(p.d))!).push(p.pe);
    const avg = (mp: Map<string, number[]>) => new Map([...mp].map(([k, v]) => [k, mean(v)]));
    return { ratio: avg(ratio), pe: avg(pe) };
  }, [all, ds.prices, ma, aumOnly]);

  const calc = useMemo(() => {
    if (pts.length < 13) return null;
    const vals = pts.map((p) => p[chart]);
    const yoy = yoySeries(vals, n);
    const avg = avgSeries(vals, n);
    const lastM = pts[pts.length - 1].m;
    const start = from ?? rangeStart(lastM, range) ?? "";
    const idx = pts.map((p, i) => i).filter((i) => pts[i].m >= start);
    const keys = idx.map((i) => mk(pts[i].m));
    // lead / lag: + draws the flow YoY that many months later (the flow leads), − earlier
    const drawn = idx.map((i) => (i - lag >= 0 && i - lag < pts.length ? yoy[i - lag] : null));
    const main = idx.map((i, j) => ({ m: pts[i].m, v: view === "abs" ? avg[i] : drawn[j] }));
    // the RTA's month values on the same trailing N months
    const nAvg = (mp: Map<string, number>) =>
      idx.map((i) => {
        const ks = pts.slice(Math.max(0, i - n + 1), i + 1).map((p) => mk(p.m));
        const v = ks.map((k) => mp.get(k));
        return ks.length === n && v.every((x) => x != null) ? mean(v as number[]) : null;
      });
    const ratio = nAvg(rtaMonths.ratio);
    const pe = nAvg(rtaMonths.pe);
    const gpe = drawn.map((g, j) => (g == null || pe[j] == null ? null : (g * 100) / pe[j]!));
    const corrWith = (xs: (number | null)[]) => pairCorr(xs.map((x, j) => [x, drawn[j]] as const).filter((p): p is [number, number] => p[0] != null && p[1] != null));
    return {
      keys,
      main,
      drawnVals: drawn.filter((v): v is number => v != null),
      series: {
        ratio: idx.map((i, j) => ({ m: pts[i].m, v: ratio[j] })),
        pe: idx.map((i, j) => ({ m: pts[i].m, v: pe[j] })),
        gpe: idx.map((i, j) => ({ m: pts[i].m, v: gpe[j] })),
      },
      corr: { ratio: corrWith(ratio), pe: corrWith(pe) },
      start: pts[idx[0]]?.m,
    };
  }, [pts, chart, n, range, from, lag, view, rtaMonths]);

  // PE vs the flow YoY fit (as the Industry AUM YoY chart's), on month averages: points per Avg months
  const fitPts = useMemo(() => {
    const cache = new Map<number, FitPt[]>();
    return (k: number): FitPt[] => {
      if (cache.has(k)) return cache.get(k)!;
      const vals = pts.map((p) => p[chart]);
      const yoy = yoySeries(vals, k);
      const lastM = pts.length ? pts[pts.length - 1].m : "";
      const start = from ?? rangeStart(lastM, range) ?? "";
      const out: FitPt[] = [];
      pts.forEach((p, i) => {
        if (p.m < start || i - lag < 0 || i - lag >= pts.length) return;
        const g = yoy[i - lag];
        const ks = pts.slice(Math.max(0, i - k + 1), i + 1).map((q) => mk(q.m));
        const v = ks.map((x) => rtaMonths.pe.get(x));
        if (g == null || ks.length !== k || v.some((x) => x == null)) return;
        out.push({ d: p.m, x: g * 100, y: mean(v as number[]) });
      });
      cache.set(k, out);
      return out;
    };
  }, [pts, chart, range, from, lag, rtaMonths]);

  if (!pts.length || !calc) {
    return <p className="aa-note">Industry monthly flows aren&apos;t loaded yet. They are read from the AMC tracker once a day by the EOD job (Admin → AMC pull runs it now).</p>;
  }

  const last = pts[pts.length - 1];
  const mainVals = calc.main.map((x) => x.v).filter((v): v is number => v != null);
  const st = mainVals.length >= 3 ? bandStats(mainVals) : null;
  const fmtMain = view === "abs" ? (v: number) => `₹${inr(v)}` : (v: number) => pct(Math.abs(v) < 0.005 ? 0 : v, 0);
  const lagTxt = lag === 0 ? "same month" : lag > 0 ? `flows lead by ${lag} mo` : `flows lag by ${-lag} mo`;
  const corrTxt = (c: ReturnType<typeof pairCorr>) => (c ? `Corr ${c.r >= 0 ? "+" : "−"}${Math.abs(c.r).toFixed(2)} · R² ${c.r2.toFixed(2)} · ${c.n} months` : "Corr — (too few months)");
  const toggle = (c: Cmp) => setCmp((s) => (s.has(c) ? new Set([...s].filter((x) => x !== c)) : new Set([...s, c])));

  // ---------- ledger (SIP contributions) ----------
  const sip = pts.map((p) => ({ m: p.m, v: p.sip, fy: fyOf(p.m), q: fqOf(p.m) }));
  const byFy = new Map<number, number[]>();
  sip.forEach((r) => (byFy.get(r.fy) ?? byFy.set(r.fy, []).get(r.fy)!).push(r.v));
  const lastFy = fyOf(last.m);
  const ytdLen = byFy.get(lastFy)!.length;
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const fyRows: { l: string; v: number; yoy: number | null; muted?: boolean }[] = [];
  if (ytdLen < 12) {
    const cur = sum(byFy.get(lastFy)!), prev = byFy.get(lastFy - 1) ? sum(byFy.get(lastFy - 1)!.slice(0, ytdLen)) : null;
    const span = `${monthShort(sip.find((r) => r.fy === lastFy)!.m).slice(0, 3)}–${monthShort(last.m).slice(0, 3)}`;
    fyRows.push({ l: `FY${String(lastFy).slice(2)} YTD (${span})`, v: cur, yoy: prev ? cur / prev - 1 : null });
    if (prev) fyRows.push({ l: `FY${String(lastFy - 1).slice(2)} same period`, v: prev, yoy: null, muted: true });
  }
  const fullFys = [...byFy.keys()].filter((y) => byFy.get(y)!.length === 12).sort((a, b) => b - a);
  const fyShow = ledgerN === 0 ? fullFys : fullFys.slice(0, Math.max(2, Math.ceil(ledgerN / 12) + 1));
  for (const y of fyShow) {
    const v = sum(byFy.get(y)!), p = byFy.get(y - 1)?.length === 12 ? sum(byFy.get(y - 1)!) : null;
    fyRows.push({ l: `FY${String(y).slice(2)}`, v, yoy: p ? v / p - 1 : null });
  }
  const qKey = (r: { fy: number; q: number }) => r.fy * 10 + r.q;
  const byQ = new Map<number, number[]>();
  sip.forEach((r) => (byQ.get(qKey(r)) ?? byQ.set(qKey(r), []).get(qKey(r))!).push(r.v));
  const prevQ = (k: number) => (k % 10 === 1 ? (Math.floor(k / 10) - 1) * 10 + 4 : k - 1);
  const qKeys = [...byQ.keys()].sort((a, b) => b - a);
  const qShow = ledgerN === 0 ? qKeys : qKeys.slice(0, Math.ceil(ledgerN / 3));
  const qRows = qShow.map((k) => {
    const v = byQ.get(k)!, len = v.length;
    const pq = byQ.get(prevQ(k)), yq = byQ.get(k - 10);
    const partial = len < 3;
    return {
      l: `Q${k % 10}FY${String(Math.floor(k / 10)).slice(2)}${partial ? ` (${len} of 3 months)` : ""}`,
      v: sum(v),
      qoq: !partial && pq?.length === 3 ? sum(v) / sum(pq) - 1 : null,
      yoy: yq && yq.length >= len ? sum(v) / sum(yq.slice(0, len)) - 1 : null,
    };
  });
  const mShow = (ledgerN === 0 ? sip : sip.slice(-ledgerN)).map((r) => {
    const i = sip.findIndex((x) => x.m === r.m);
    return { l: monthLong(r.m), v: r.v, mom: i > 0 ? r.v / sip[i - 1].v - 1 : null, yoy: i >= 12 ? r.v / sip[i - 12].v - 1 : null };
  }).reverse();

  const chartLabel = (
    <label className="flex items-center gap-1.5">
      <span className={LBL}>Chart</span>
      <select className="rounded-md border bg-card px-2 py-1 text-xs" value={pick} onChange={(e) => setPick(e.target.value as FlowKey | "aum")} aria-label="Chart">
        {[...CHARTS, AUM_CHART].map((c) => (
          <option key={c.v} value={c.v}>
            {c.l}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      <div className="aa-reused">
        <div className="space-y-3 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Latest industry SIP · AMFI</p>
              <p className="font-mono text-2xl font-semibold tabular-nums">
                ₹{inr(last.sip)} Cr <span className="text-sm font-normal text-muted-foreground">{monthLong(last.m)}</span>
              </p>
            </div>
            <p className="text-xs text-muted-foreground">
              Equity net flows ₹{inr(last.net)} Cr · Bulk flows ₹{inr(last.bulk)}{" "}Cr
              {flows.syncedAt && <> · synced {new Date(flows.syncedAt).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}</>}
            </p>
          </div>

          {pick === "aum" ? (
            <IndustryAumYoy ds={ds} ma={ma} aumOnly={aumOnly} rta={rta} chartSelect={chartLabel} />
          ) : (
            <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border bg-background p-2">
            {chartLabel}
            <label className="flex items-center gap-1.5">
              <span className={LBL}>Avg months</span>
              <input
                style={{ width: 48 }} className="rounded-md border bg-card px-2 py-1 text-xs tabular-nums"
                inputMode="numeric"
                aria-label="Average months"
                value={n}
                onChange={(e) => setAvgN((a) => ({ ...a, [chart]: Math.max(1, Math.min(12, Math.round(Number(e.target.value) || 1))) }))}
              />
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={LBL}>Range</span>
              <RangeButtons value={range} onChange={setRange} label="SIP range" from={{ value: from, set: setFrom, max: last.m, min: pts[0].m }} />
            </div>
            <div className="flex items-center gap-1" role="group" aria-label="Values">
              <button type="button" className={view === "abs" ? btnOn : btnOff} aria-pressed={view === "abs"} onClick={() => setView("abs")}>
                Absolute
              </button>
              <button type="button" className={view === "yoy" ? btnOn : btnOff} aria-pressed={view === "yoy"} onClick={() => setView("yoy")}>
                YoY %
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border bg-background p-2">
            <div className="flex items-center gap-1" role="group" aria-label={`Compare ${rta}`}>
              <span className={LBL} style={{ marginRight: 4 }}>Compare {rta}</span>
              {CMPS.map((c) => (
                <button key={c.v} type="button" className={cmp.has(c.v) ? btnOn : btnOff} aria-pressed={cmp.has(c.v)} onClick={() => toggle(c.v)}>
                  {c.l}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <span className={LBL} style={{ marginRight: 4 }}>Flow lead / lag</span>
              <button type="button" className={btnOff} aria-label="Flows earlier" disabled={lag <= -6} onClick={() => setLag((l) => l - 1)}>
                −
              </button>
              <span style={{ width: 48 }} className="text-center font-mono text-xs tabular-nums">
                {lag > 0 ? "+" : lag < 0 ? "−" : ""}
                {Math.abs(lag)}{" "}mo
              </span>
              <button type="button" className={btnOff} aria-label="Flows later" disabled={lag >= 6} onClick={() => setLag((l) => l + 1)}>
                +
              </button>
              <button type="button" className={btnOff} onClick={() => setLag(0)} disabled={lag === 0}>
                Reset
              </button>
              <span className="ml-1 text-xs text-muted-foreground">{lagTxt}</span>
            </div>
          </div>

          <div className="space-y-1">
            <p className="text-sm font-medium">
              {meta.unit} · {view === "abs" ? `₹ Cr${n > 1 ? `, ${n}-month avg` : ""}` : `YoY growth${n > 1 ? ` of the ${n}-month avg` : ""}`}
              <Info
                label={meta.l}
                rows={[
                  ["Source", "AMFI monthly data, via the AMC Live AUM Tracker (read-only, daily)"],
                  ["YoY", `Average of the last ${n} month${n > 1 ? "s" : ""} vs the same months a year earlier; blank when that earlier average isn't positive`],
                  ["Bands", "Mean ±1 / ±2 SD of the months shown"],
                ]}
              />
            </p>
            {st && (
              <p className="font-mono text-xs text-muted-foreground">
                Mean {view === "abs" ? `₹${inr(st.m)} Cr` : pct(st.m)} · Current {view === "abs" ? `₹${inr(st.cur)} Cr` : pct(st.cur)} ·{" "}
                <span className={st.z < 0 ? "text-emerald-600" : "text-red-600"}>Z-score {signed(st.z)}σ</span> · {st.n}{" "}months
              </p>
            )}
            <MonthBand data={calc.main} fmt={fmtMain} name={view === "abs" ? meta.unit : `${meta.unit} YoY`} />
          </div>

          {cmp.has("pe") && (
            <div className="space-y-1 border-t pt-3">
              <p className="text-sm font-medium">PE ratio · {rta}</p>
              <p className="text-xs text-muted-foreground">TTM PE · month averages{n > 1 ? ` over ${n} months` : ""} · bands: Mean ±1 / ±2 SD of the months shown</p>
              <p className="font-mono text-xs text-muted-foreground">vs {meta.unit} YoY: {corrTxt(calc.corr.pe)}</p>
              <MonthBand data={calc.series.pe} fmt={(v) => `${v.toFixed(0)}x`} name="TTM PE" />
            </div>
          )}
          {cmp.has("pe") && (
            <FitView
              pts={fitPts(n)}
              scan={[1, 2, 3, 4, 6, 9, 12].map((k) => {
                const q = fitPts(k);
                return { k, label: `${k}M`, r2: q.length >= 6 ? pairCorr(q.map((p) => [p.x, p.y]))?.r2 ?? null : null };
              })}
              n={n}
              onPickN={(k) => setAvgN((a) => ({ ...a, [chart]: k }))}
              xLabel={`${meta.unit} YoY`}
              unit="months"
              scanLabel="Avg months"
              peLbl={n > 1 ? `${n}-month avg PE` : "monthly avg PE"}
              basisNote={`${n > 1 ? `${n}-month avg` : "monthly"} flows and PE month averages${lag ? ` · ${lagTxt}` : ""}`}
              rta={rta}
              minN={6}
            />
          )}
          {cmp.has("ratio") && (
            <div className="space-y-1 border-t pt-3">
              <p className="text-sm font-medium">Ratio · {rta}</p>
              <p className="text-xs text-muted-foreground">
                Price ÷ {ma}D-avg {basisUnit} ({aumOnly ? "raw price" : `${ma}D-avg price`}, the Ratio tab&apos;s toolbar) · month averages{n > 1 ? ` over ${n} months` : ""}{" "}· bands: Mean ±1 / ±2 SD of the months shown
              </p>
              <p className="font-mono text-xs text-muted-foreground">vs {meta.unit} YoY: {corrTxt(calc.corr.ratio)}</p>
              <MonthBand data={calc.series.ratio} fmt={(v) => v.toExponential(2)} name="Ratio" />
            </div>
          )}
          {cmp.has("gpe") && (
            <div className="space-y-1 border-t pt-3">
              <p className="text-sm font-medium">
                {meta.unit} YoY ÷ PE · {rta}
              </p>
              <p className="text-xs text-muted-foreground">
                {meta.unit} YoY (% points) ÷ {rta}{" "}TTM PE (month averages) · bands: Mean ±1 / ±2 SD of the months shown
              </p>
              {(() => {
                const v = calc.series.gpe.map((x) => x.v).filter((x): x is number => x != null);
                if (v.length < 3) return null;
                const b = bandStats(v);
                return (
                  <p className="font-mono text-xs text-muted-foreground">
                    Mean {b.m.toFixed(2)} · Current {b.cur.toFixed(2)} · <span className={b.z < 0 ? "text-emerald-600" : "text-red-600"}>Z-score {signed(b.z)}σ</span> · {b.n}{" "}months
                  </p>
                );
              })()}
              <MonthBand data={calc.series.gpe} fmt={(v) => v.toFixed(2)} name="Growth ÷ PE" />
            </div>
          )}
            </>
          )}
        </div>
      </div>

      <section className="pl-panel vm" aria-label="Industry SIP ledger" style={{ marginTop: 16 }}>
        <Band title="Industry SIP contributions · Ledger" unit="₹ Cr · sums of monthly SIP · AMFI" />
        <div className="aa-controls" style={{ paddingTop: 8 }}>
          <span className={LBL}>Months</span>
          <div className="vm-seg" role="group" aria-label="Ledger months">
            {LEDGER_MONTHS.map((m) => (
              <button key={m} type="button" aria-pressed={ledgerN === m} onClick={() => setLedgerN(m)}>
                {m === 0 ? "All" : m}
              </button>
            ))}
          </div>
        </div>
        <div className="ms-wrap" style={{ paddingTop: 8 }}>
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col">Financial year</th>
                <th scope="col">Val (₹ Cr)</th>
                <th scope="col" />
                <th scope="col">YoY %</th>
              </tr>
            </thead>
            <tbody>
              {fyRows.map((r) => (
                <tr key={r.l} className={r.muted ? undefined : "ms-strong"}>
                  <th scope="row">{r.l}</th>
                  <td>{inr(r.v)}</td>
                  <td />
                  <td>{r.yoy != null && <Chg v={r.yoy} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="ms-t" style={{ marginTop: 12 }}>
            <thead>
              <tr>
                <th scope="col">Quarter</th>
                <th scope="col">Val (₹ Cr)</th>
                <th scope="col">QoQ %</th>
                <th scope="col">YoY %</th>
              </tr>
            </thead>
            <tbody>
              {qRows.map((r) => (
                <tr key={r.l}>
                  <th scope="row">{r.l}</th>
                  <td>{inr(r.v)}</td>
                  <td>{r.qoq != null ? <Chg v={r.qoq} /> : "—"}</td>
                  <td>{r.yoy != null ? <Chg v={r.yoy} /> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="ms-t" style={{ marginTop: 12 }}>
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th scope="col">Val (₹ Cr)</th>
                <th scope="col">MoM %</th>
                <th scope="col">YoY %</th>
              </tr>
            </thead>
            <tbody>
              {mShow.map((r) => (
                <tr key={r.l}>
                  <th scope="row">{r.l}</th>
                  <td>{inr(r.v)}</td>
                  <td>{r.mom != null ? <Chg v={r.mom} /> : "—"}</td>
                  <td>{r.yoy != null ? <Chg v={r.yoy} /> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
          Monthly SIP contributions across all mutual funds, as published by AMFI (read once a day from the AMC Live AUM Tracker; data to {monthLong(last.m)}).
          Quarters and years are sums of their months; a quarter still in progress is compared with the same months a year earlier and has no QoQ. On the chart,
          Avg months averages the last N months and compares them with the same N months a year earlier (SIP opens on 1, net and bulk flows on 3); the
          {` ${rta}`} Ratio and PE month averages are put on the same N months. Compare stacks {rta}&apos;s own lines underneath, each with its Mean ±1 / ±2 SD over
          the same range: the Ratio as the Ratio tab draws it (its toolbar&apos;s Moving avg and AUM-only avg, on the industry AUM basis selected), and the TTM PE
          (from {rta}&apos;s listing). Corr and R² pair each month&apos;s {rta}{" "}value with the flow YoY drawn above it. Flow lead / lag moves the flow line up to 6
          months later (+, flows lead) or earlier (−). Bulk flows are equity net flows minus SIP contributions (AMFI&apos;s SIP total, which also holds some
          non-equity SIPs); they are negative in many months, and those months&apos; year-later YoY is left blank.
        </p>
      </section>
    </>
  );
}
