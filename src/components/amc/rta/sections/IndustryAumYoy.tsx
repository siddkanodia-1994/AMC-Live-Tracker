"use client";
// Ported from saketmehrotratusk/rta-live-aum-tracker @ 029e69e (components/sections/IndustryAumYoy.tsx). Changes, all "port:": imports point at src/lib/rta; JSX leading spaces as {" "}.
// Industry AUM YoY growth (replica of the AMC tracker's per-AMC "Equity AUM · YoY growth" chart, on our daily
// industry AUM): average daily AUM over the last N trading days vs the same N trading days a year earlier,
// with Mean ±1 / ±2 SD bands of the days shown; the selected RTA's Ratio / PE / Growth ÷ PE underneath
// (N-day average or daily) with Corr / R² against the AUM YoY.
import { useMemo, useState, type ReactNode } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AumRow, Dataset } from "@/lib/rta/data";
import { bandStats, pairCorr } from "@/lib/rta/industryFlows";
import {
  fmtLong,
  fmtMonYY,
  inr,
  movingAvg,
  pct,
  rangeStart,
  signed,
  type Range,
} from "@/lib/rta/stats";
import { BAND_COLORS } from "../charts";
import { Info, RangeButtons } from "../ui";
import PeYoyFit from "./PeYoyFit";

const btnOn = "rounded-md bg-foreground px-2 py-1 text-xs text-background";
const btnOff =
  "rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground";
const LBL =
  "text-[10px] font-bold tracking-wide text-muted-foreground uppercase";
type Basis = "tot" | "eq";
const BASIS: { v: Basis; l: string; unit: string }[] = [
  { v: "tot", l: "Total", unit: "total industry AUM" },
  { v: "eq", l: "Equity", unit: "industry equity AUM" },
];
type Cmp = "ratio" | "pe" | "gpe";
const CMPS: { v: Cmp; l: string; c: string }[] = [
  { v: "ratio", l: "Ratio", c: "#e0a526" },
  { v: "pe", l: "PE ratio", c: "#138a5e" },
  { v: "gpe", l: "Growth ÷ PE", c: "#c2185b" },
];
const DEFAULT_FROM = "2023-12-01";
const BANDS: [number, string, string][] = [
  [2, BAND_COLORS.p2, "+2 SD"],
  [1, BAND_COLORS.p1, "+1 SD"],
  [0, BAND_COLORS.avg, "Mean"],
  [-1, BAND_COLORS.m1, "−1 SD"],
  [-2, BAND_COLORS.m2, "−2 SD"],
];

/** Round axis ticks (1 / 2 / 2.5 / 5 × 10^k steps) covering [lo, hi]. */
function niceTicks(lo: number, hi: number, target = 6): number[] {
  const raw = (hi - lo) / target || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((x) => x >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v <= hi + step * 0.999; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

/** Daily series with Mean ±1 / ±2 SD lines and an AMC-dashboard style tooltip (value, σ, band levels). */
function DayBand({
  data,
  fmt,
  tipFmt,
  title,
  color = BAND_COLORS.series,
  height = 300,
}: {
  data: { d: string; v: number | null }[];
  fmt: (v: number) => string;
  tipFmt?: (v: number) => string;
  title: string;
  color?: string;
  height?: number;
}) {
  const vs = data.map((x) => x.v).filter((v): v is number => v != null);
  if (vs.length < 3)
    return <p className="aa-note">Not enough days in this range.</p>;
  const { m, s } = bandStats(vs);
  const lo = Math.min(m - 2.2 * s, ...vs),
    hi = Math.max(m + 2.2 * s, ...vs);
  const yt = niceTicks(lo, hi);
  const months = data.filter(
    (x, i) => i === 0 || x.d.slice(0, 7) !== data[i - 1].d.slice(0, 7),
  );
  const step = Math.max(1, Math.round(months.length / 12));
  const ticks = months.filter((_, i) => i % step === 0).map((x) => x.d);
  return (
    <div className="w-full" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={data}
          margin={{ top: 8, right: 48, bottom: 0, left: 0 }}
        >
          <CartesianGrid stroke="#e5e5e5" vertical={false} />
          <XAxis
            dataKey="d"
            ticks={ticks}
            tickFormatter={fmtMonYY}
            tick={{ fill: "#666", fontSize: 11 }}
            interval={0}
          />
          <YAxis
            tick={{ fill: "#666", fontSize: 11 }}
            width={56}
            domain={[yt[0], yt[yt.length - 1]]}
            ticks={yt}
            tickFormatter={(v) => fmt(Number(v))}
          />
          <Tooltip
            content={({ active, payload, label }) => {
              const v =
                active && payload?.length
                  ? (payload[0].value as number | null)
                  : null;
              if (v == null) return null;
              return (
                <div
                  style={{
                    background: "#fff",
                    border: "1px solid #ddd",
                    borderRadius: 6,
                    padding: "8px 12px",
                    fontSize: 12,
                    minWidth: 200,
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>
                    {title} · {fmtLong(String(label))}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 12,
                      marginBottom: 6,
                    }}
                  >
                    <span>Value</span>
                    <b>
                      {(tipFmt ?? fmt)(v)}{" "}
                      <span style={{ fontWeight: 400 }}>
                        ({signed(s ? (v - m) / s : 0)}σ)
                      </span>
                    </b>
                  </div>
                  {BANDS.map(([k, c, l]) => (
                    <div
                      key={k}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 12,
                        color: k === 0 ? "#444" : c,
                      }}
                    >
                      <span>{l}</span>
                      <b>{(tipFmt ?? fmt)(m + k * s)}</b>
                    </div>
                  ))}
                </div>
              );
            }}
          />
          {BANDS.map(([k, c, l]) => (
            <ReferenceLine
              key={k}
              y={m + k * s}
              stroke={c}
              strokeWidth={k === 0 ? 1.5 : 1.25}
              strokeDasharray={k === 0 ? undefined : "6 5"}
              label={{ value: l, position: "right", fill: c, fontSize: 10 }}
            />
          ))}
          <Line
            dataKey="v"
            stroke={color}
            strokeWidth={2.25}
            dot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Trailing average of the last n values (null until n values exist). */
const trail = (xs: (number | null)[], n: number) =>
  xs.map((_, i) => {
    if (i < n - 1) return null;
    const w = xs.slice(i - n + 1, i + 1);
    return w.every((x) => x != null)
      ? (w as number[]).reduce((a, b) => a + b, 0) / n
      : null;
  });
const yearBack = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;

export default function IndustryAumYoy({
  ds,
  ma,
  aumOnly,
  rta,
  chartSelect,
}: {
  ds: Dataset;
  ma: number;
  aumOnly: boolean;
  rta: string;
  chartSelect: ReactNode;
}) {
  const [basis, setBasis] = useState<Basis>("tot");
  const [n, setN] = useState(30);
  const [nTxt, setNTxt] = useState("30");
  const [range, setRange] = useState<Range>("3Y");
  const [from, setFrom] = useState<string | null>(DEFAULT_FROM);
  const [view, setView] = useState<"yoy" | "abs">("yoy");
  const [cmp, setCmp] = useState<Set<Cmp>>(new Set(["pe", "gpe"]));
  const [smooth, setSmooth] = useState(true);
  const bMeta = BASIS.find((b) => b.v === basis)!;

  const calc = useMemo(() => {
    const rows: AumRow[] = ds.aum;
    if (rows.length < n + 260) return null;
    const vals = rows.map((r) => r[basis]);
    const avg = trail(vals, n);
    // YoY: this N-day average vs the N-day average ending on the last trading day on/before the date a year earlier
    const dates = rows.map((r) => r.d);
    let j = 0;
    const yoy = rows.map((r, i) => {
      const t = yearBack(r.d);
      while (j + 1 < dates.length && dates[j + 1] <= t) j++;
      if (dates[j] > t || avg[i] == null) return null;
      const a0 = avg[j];
      return a0 ? avg[i]! / a0 - 1 : null;
    });
    const first = yoy.findIndex((v) => v != null);
    const last = rows[rows.length - 1].d;
    const start = from ?? rangeStart(last, range) ?? "";
    const idx = rows
      .map((_, i) => i)
      .filter((i) => rows[i].d >= start && i >= first);
    const main = idx.map((i) => ({
      d: rows[i].d,
      v: view === "abs" ? avg[i] : yoy[i],
    }));
    const drawn = idx.map((i) => yoy[i]);

    // the RTA's daily Ratio (Ratio tab's definition on this chart's AUM basis) and TTM PE, joined on price days
    // (as the Ratio tab: on the days with a price, price or its moving average ÷ the AUM moving average)
    const px = new Map(ds.prices.map((p) => [p.d, p]));
    const joined = rows.filter((r) => px.has(r.d));
    const aumMa = movingAvg(
      joined.map((r) => r[basis]),
      ma,
    );
    const pxMa = movingAvg(
      joined.map((r) => px.get(r.d)!.c),
      ma,
    );
    const ratioBy = new Map<string, number>();
    joined.forEach((r, k) => {
      const a = aumMa[k],
        p = aumOnly ? px.get(r.d)!.c : pxMa[k];
      if (a != null && p != null) ratioBy.set(r.d, p / a);
    });
    const ratioD = rows.map((r) => ratioBy.get(r.d) ?? null);
    const peD = rows.map((r) => px.get(r.d)?.pe ?? null);
    const sm = (xs: (number | null)[]) => {
      if (!smooth) return xs;
      // average of the last n trading days that have a value
      return xs.map((_, i) => {
        const w: number[] = [];
        for (let k = i; k >= 0 && w.length < n; k--)
          if (xs[k] != null) w.push(xs[k]!);
        return w.length === n ? w.reduce((a, b) => a + b, 0) / n : null;
      });
    };
    const ratio = sm(ratioD),
      pe = sm(peD);
    const pick = (xs: (number | null)[]) =>
      idx.map((i) => ({ d: rows[i].d, v: xs[i] }));
    const gpe = idx.map((i, k) =>
      drawn[k] == null || pe[i] == null ? null : (drawn[k]! * 100) / pe[i]!,
    );
    const corrWith = (xs: (number | null)[]) =>
      pairCorr(
        idx
          .map((i, k) => [xs[i], drawn[k]] as const)
          .filter((p): p is [number, number] => p[0] != null && p[1] != null),
      );
    return {
      main,
      series: {
        ratio: pick(ratio),
        pe: pick(pe),
        gpe: idx.map((i, k) => ({ d: rows[i].d, v: gpe[k] })),
      },
      corr: { ratio: corrWith(ratio), pe: corrWith(pe) },
      start: rows[idx[0]]?.d,
      peD,
      dataFrom: rows[0].d,
      yoyFrom: rows[first]?.d,
      last,
    };
  }, [ds.aum, ds.prices, basis, n, range, from, view, ma, aumOnly, smooth]);

  const toggle = (c: Cmp) =>
    setCmp((s) =>
      s.has(c) ? new Set([...s].filter((x) => x !== c)) : new Set([...s, c]),
    );
  const vs = calc
    ? calc.main.map((x) => x.v).filter((v): v is number => v != null)
    : [];
  const st = vs.length >= 3 ? bandStats(vs) : null;
  const fmtMain =
    view === "abs"
      ? (v: number) => `₹${inr(v / 1e5, 2)}L`
      : (v: number) => pct(v, 0);
  const corrTxt = (c: ReturnType<typeof pairCorr>) =>
    c
      ? `Corr ${c.r >= 0 ? "+" : "−"}${Math.abs(c.r).toFixed(2)} · R² ${c.r2.toFixed(2)} · ${c.n} days`
      : "Corr — (too few days)";
  const avgTxt = smooth ? `${n}-trading-day average` : "daily";
  const z = (x: number) => (
    <span className={x < 0 ? "text-emerald-600" : "text-red-600"}>
      Z-score {signed(x)}σ
    </span>
  );
  const bandLine = (
    xs: { v: number | null }[],
    f: (v: number) => string,
    unit = "days",
  ) => {
    const v = xs.map((x) => x.v).filter((x): x is number => x != null);
    if (v.length < 3) return null;
    const b = bandStats(v);
    return (
      <p className="font-mono text-xs text-muted-foreground">
        Mean {f(b.m)} · Current {f(b.cur)} · {z(b.z)} · {b.n} {unit}
      </p>
    );
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border bg-background p-2">
        {chartSelect}
        <div
          className="flex items-center gap-1"
          role="group"
          aria-label="Industry AUM YoY basis"
        >
          {BASIS.map((b) => (
            <button
              key={b.v}
              type="button"
              className={basis === b.v ? btnOn : btnOff}
              aria-pressed={basis === b.v}
              onClick={() => setBasis(b.v)}
            >
              {b.l}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5">
          <span className={LBL}>Avg days</span>
          <input
            style={{ width: 52 }}
            className="rounded-md border bg-card px-2 py-1 text-xs tabular-nums"
            inputMode="numeric"
            aria-label="Average trading days"
            value={nTxt}
            onChange={(e) => setNTxt(e.target.value)}
            onBlur={() => {
              const v = Math.max(
                1,
                Math.min(250, Math.round(Number(nTxt) || 30)),
              );
              setN(v);
              setNTxt(String(v));
            }}
            onKeyDown={(e) =>
              e.key === "Enter" && (e.target as HTMLInputElement).blur()
            }
          />
        </label>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={LBL}>Range</span>
          <RangeButtons
            value={range}
            onChange={setRange}
            label="AUM YoY range"
            from={{
              value: from,
              set: setFrom,
              max: calc?.last ?? "",
              min: calc?.yoyFrom,
            }}
          />
        </div>
        <div
          className="flex items-center gap-1"
          role="group"
          aria-label="Values"
        >
          <button
            type="button"
            className={view === "abs" ? btnOn : btnOff}
            aria-pressed={view === "abs"}
            onClick={() => setView("abs")}
          >
            Absolute
          </button>
          <button
            type="button"
            className={view === "yoy" ? btnOn : btnOff}
            aria-pressed={view === "yoy"}
            onClick={() => setView("yoy")}
          >
            YoY %
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border bg-background p-2">
        <div
          className="flex items-center gap-1"
          role="group"
          aria-label={`Compare ${rta}`}
        >
          <span className={LBL} style={{ marginRight: 4 }}>
            Compare {rta}
          </span>
          {CMPS.map((c) => (
            <button
              key={c.v}
              type="button"
              className={cmp.has(c.v) ? btnOn : btnOff}
              aria-pressed={cmp.has(c.v)}
              onClick={() => toggle(c.v)}
            >
              <span
                style={{
                  display: "inline-block",
                  width: 12,
                  height: 2,
                  background: c.c,
                  verticalAlign: "middle",
                  marginRight: 6,
                }}
              />
              {c.l}
            </button>
          ))}
        </div>
        <div
          className="flex items-center gap-1"
          role="group"
          aria-label="Compare smoothing"
        >
          <button
            type="button"
            className={smooth ? btnOn : btnOff}
            aria-pressed={smooth}
            onClick={() => setSmooth(true)}
          >
            {n}D avg
          </button>
          <button
            type="button"
            className={!smooth ? btnOn : btnOff}
            aria-pressed={!smooth}
            onClick={() => setSmooth(false)}
          >
            Daily
          </button>
        </div>
      </div>

      {!calc ? (
        <p className="aa-note">
          Not enough daily AUM history for a {n}-day YoY.
        </p>
      ) : (
        <>
          <div className="space-y-1">
            <p className="text-sm font-medium">
              Industry AUM · {bMeta.l} ·{" "}
              {view === "abs"
                ? `₹ Cr, ${n}-trading-day average`
                : `YoY growth of the ${n}-trading-day average`}
              <Info
                label="Industry AUM YoY growth"
                rows={[
                  [
                    "Source",
                    "Our modelled daily industry AUM: AMFI month-end net AUM, moved daily by NIFTY 500 (debt incl. liquid & overnight at the debt growth rate)",
                  ],
                  [
                    "YoY",
                    `Average daily ${bMeta.unit} over the last ${n} trading days vs the ${n} trading days ending on the same date a year earlier`,
                  ],
                  ["Bands", "Mean ±1 / ±2 SD of the days shown"],
                ]}
              />
            </p>
            {st && (
              <p className="font-mono text-xs text-muted-foreground">
                Mean {view === "abs" ? `₹${inr(st.m)} Cr` : `YoY ${pct(st.m)}`}{" "}
                · Current {view === "abs" ? `₹${inr(st.cur)} Cr` : pct(st.cur)}{" "}
                · {z(st.z)} · {st.n} days · Avg daily {bMeta.unit} over the last{" "}
                {n}{" "}trading days
                {view === "yoy"
                  ? ` vs the same ${n} trading days a year earlier`
                  : ""}{" "}
                · starts {calc.start ? fmtLong(calc.start) : "—"}{" "}(daily AUM
                from {fmtLong(calc.dataFrom)}; days are trading days)
              </p>
            )}
            <DayBand
              data={calc.main}
              fmt={fmtMain}
              tipFmt={view === "abs" ? (v) => `₹${inr(v)} Cr` : (v) => pct(v, 1)}
              title={`Industry ${bMeta.l} AUM · ${n}D avg${view === "yoy" ? " YoY" : ""}`}
            />
            {view === "abs" && (
              <p className="text-xs text-muted-foreground">
                Axis in ₹ lakh Cr; the tooltip shows ₹ Cr.
              </p>
            )}
          </div>

          {cmp.has("pe") && (
            <div className="space-y-1 border-t pt-3">
              <p className="text-sm font-medium" style={{ color: CMPS[1].c }}>
                PE ratio · {rta}
              </p>
              <p className="text-xs text-muted-foreground">
                TTM PE · {avgTxt}{" "}· bands: Mean ±1 / ±2 SD of the days shown ·
                vs AUM YoY{smooth ? ` (${n}D avg)` : ""}:{" "}
                {corrTxt(calc.corr.pe)}
              </p>
              {bandLine(calc.series.pe, (v) => `${v.toFixed(1)}x`)}
              <DayBand
                data={calc.series.pe}
                fmt={(v) => `${v.toFixed(1)}x`}
                title={`PE ratio · ${rta}`}
                color={CMPS[1].c}
                height={260}
              />
            </div>
          )}
          {cmp.has("pe") && calc.start && (
            <PeYoyFit
              rows={ds.aum}
              basis={basis}
              basisLabel={`Industry ${bMeta.l.toLowerCase()} AUM`}
              peD={calc.peD}
              start={calc.start}
              n={n}
              smooth={smooth}
              onPickN={(k) => {
                setN(k);
                setNTxt(String(k));
              }}
              rta={rta}
            />
          )}
          {cmp.has("ratio") && (
            <div className="space-y-1 border-t pt-3">
              <p className="text-sm font-medium" style={{ color: CMPS[0].c }}>
                Ratio · {rta}
              </p>
              <p className="text-xs text-muted-foreground">
                Price ÷ {ma}D-avg {bMeta.unit}{" "}(
                {aumOnly ? "raw price" : `${ma}D-avg price`}, the Ratio
                tab&apos;s toolbar) · {avgTxt}{" "}· bands: Mean ±1 / ±2 SD of the
                days shown · vs AUM YoY: {corrTxt(calc.corr.ratio)}
              </p>
              {bandLine(calc.series.ratio, (v) => v.toExponential(2))}
              <DayBand
                data={calc.series.ratio}
                fmt={(v) => v.toExponential(2)}
                title={`Ratio · ${rta}`}
                color={CMPS[0].c}
                height={260}
              />
            </div>
          )}
          {cmp.has("gpe") && (
            <div className="space-y-1 border-t pt-3">
              <p className="text-sm font-medium" style={{ color: CMPS[2].c }}>
                Growth ÷ PE · {rta}
              </p>
              <p className="text-xs text-muted-foreground">
                Industry {bMeta.l.toLowerCase()} AUM YoY (% points) ÷ {rta}{" "}TTM
                PE ({avgTxt}) · bands: Mean ±1 / ±2 SD of the days shown
              </p>
              {bandLine(calc.series.gpe, (v) => v.toFixed(2))}
              <DayBand
                data={calc.series.gpe}
                fmt={(v) => v.toFixed(2)}
                title={`Growth ÷ PE · ${rta}`}
                color={CMPS[2].c}
                height={260}
              />
            </div>
          )}
        </>
      )}
    </>
  );
}
