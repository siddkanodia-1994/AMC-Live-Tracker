/* eslint-disable react-hooks/set-state-in-effect, react-hooks/static-components -- port: verbatim from rta-live-aum-tracker (no lint config there; these rules postdate it); left unchanged so it behaves exactly as the old site. */
"use client";
import type { KfinSotp } from "@/lib/rta/sotp";
import { buildDefaults, runBuild, type BuildIn } from "@/lib/rta/kfinBuild";
import KfinSotpPanel from "./KfinSotp";
import { useEffect, useMemo, useState, type SetStateAction } from "react";
import type { Dataset, Joined } from "@/lib/rta/data";
import { computeFit } from "@/lib/rta/fit";
import { blankBroker, effWeights, MAX_BROKERS, sameValuation, SD_BASES, SD_SPREADS, sdLevelsText, sdText, sdTrio, TARGET_YEARS, TODAY_CUSTOM, type FitMode, type SdLevels, type WeightsDefault, type Broker, type SavedValuation, type TargetYear, type Trio, type ValInputs, type ValMethods, type ValuationConfig, type ValWeights } from "@/lib/rta/valuation";
import { fmtLong, fmtShort, inr, mean, parseD, RANGE_LABEL, rangeStart, sd, type Range } from "@/lib/rta/stats";
import { BAND_COLORS, BandChart } from "../charts";
import { Band, Chg, Info, RangeButtons, Seg } from "../ui";

type Inputs = ValInputs;
type TrioKey = "pe" | "ps" | "pat" | "rev" | "pat29" | "rev29" | "pat30" | "rev30";
type Weights = ValWeights;
type MethodSettings = ValMethods;

const WEIGHT_OPTS = Array.from({ length: 21 }, (_, i) => i * 5);
const apply = <T,>(v: SetStateAction<T>, prev: T): T => (typeof v === "function" ? (v as (p: T) => T)(prev) : v);

const TODAY_OPTS = [
  { v: 0, l: "Last close (0D)" },
  { v: 5, l: "5D avg" },
  { v: 10, l: "10D avg" },
  { v: 20, l: "20D avg" },
  { v: 45, l: "45D avg" },
  { v: TODAY_CUSTOM, l: "Custom" },
];
const FIT_MODES: { v: FitMode; l: string }[] = [
  { v: "fit", l: "Best fit model" },
  { v: "model", l: "Model SD" },
];
/** "3Y", "Since Jan-23" or "From 1 Dec 2023 · 3.0Y" */
const periodText = (range: Range, from: string | null, last: string) =>
  from ? `From ${fmtLong(from)} · ${((parseD(last).getTime() - parseD(from).getTime()) / (365.25 * 864e5)).toFixed(1)}Y` : RANGE_LABEL[range];

function bandStats(ds: Dataset, key: "pe" | "ps", range: Range, from: string | null) {
  const start = from ?? rangeStart(ds.asOf, range);
  const data = ds.prices.filter((p) => p[key] != null && (!start || p.d >= start)).map((p) => ({ d: p.d, v: p[key] as number }));
  const vs = data.map((x) => x.v);
  const m = mean(vs), s = sd(vs);
  const cur = vs[vs.length - 1];
  return { data, m, s, cur, z: (cur - m) / s, start: data[0]?.d ?? ds.asOf };
}

function num(v: string): number | null {
  const n = Number(v.replace(/,/g, ""));
  return v.trim() === "" || !isFinite(n) ? null : n;
}

export default function Valuation({
  ds,
  all,
  basisUnit,
  cfg,
  setCfg,
  saved,
  onSaved,
  projected,
  sotp,
  sdDef,
  sdDefSaved,
  setSdDef,
  onSdDefSaved,
  wDef,
  wDefSaved,
  setWDef,
  onWDefSaved,
}: {
  wDef: WeightsDefault; // shared default weights (working copy)
  wDefSaved: WeightsDefault;
  setWDef: (w: WeightsDefault) => void;
  onWDefSaved: (w: WeightsDefault) => void;
  sdDef: SdLevels; // shared default SD levels (working copy)
  sdDefSaved: SdLevels;
  setSdDef: (l: SdLevels) => void;
  onSdDefSaved: (l: SdLevels) => void;
  sotp?: KfinSotp | null; // KFintech core SOTP (workbook named ranges); null / absent for CAMS
  ds: Dataset;
  all: Joined[];
  basisUnit: string;
  cfg: ValuationConfig;
  setCfg: (f: (c: ValuationConfig) => ValuationConfig) => void;
  saved: SavedValuation;
  onSaved: (v: SavedValuation) => void;
  projected: Record<number, { pat: number | null; rev: number | null; eps: number | null }>;
}) {
  const last = ds.prices[ds.prices.length - 1];
  const cmp = last.c;
  const ttmShares = last.mcap / last.c; // ₹ Cr ÷ ₹ → crore shares
  const ttmPat = last.pe ? last.mcap / last.pe : null;
  const ttmRev = last.ps ? last.mcap / last.ps : null;

  const bandRange = cfg.bandRange;
  const bandFrom = cfg.bandFrom;
  const setBandRange = (r: Range) => setCfg((c) => ({ ...c, bandRange: r }));
  const bandTxt = periodText(bandRange, bandFrom, ds.asOf);
  const inp = cfg.inputs;
  const setInp = (v: SetStateAction<Inputs>) => setCfg((c) => ({ ...c, inputs: apply(v, c.inputs) }));
  // Weights (AMC dashboard framework): this RTA's own, else the shared default; India P/E is always this RTA's
  const w = effWeights(cfg, wDef);
  const [wMode, setWMode] = useState<"own" | "all">("own");
  const shownW: Weights = wMode === "own" ? w : { ...wDef, core: w.core };
  const setWeight = (k: keyof Weights, v: number) => {
    if (k === "core") return setCfg((c) => ({ ...c, weights: { ...c.weights, core: v } }));
    if (wMode === "all") return setWDef({ ...wDef, [k]: v });
    setCfg((c) => ({ ...c, weightsOwn: true, weights: { ...effWeights(c, wDef), [k]: v } }));
  };
  const wDefDirty = (Object.keys(wDef) as (keyof WeightsDefault)[]).some((k) => wDef[k] !== wDefSaved[k]);
  const ms = cfg.methods;
  const setMs = (v: SetStateAction<MethodSettings>) => setCfg((c) => ({ ...c, methods: apply(v, c.methods) }));
  // Ratio and Best fit share one Period / History AUM avg / Today's AUM: write both sets of fields together
  const setShared = (p: { range?: Range; ma?: number; today?: number }) =>
    setMs((m) => ({
      ...m,
      ...(p.range ? { ratioRange: p.range, fitRange: p.range } : {}),
      ...(p.ma ? { ratioMa: p.ma, fitMa: p.ma } : {}),
      ...(p.today !== undefined ? { ratioToday: p.today, fitToday: p.today } : {}),
    }));
  const periodTxt = periodText(ms.ratioRange, ms.from, ds.asOf);
  // SD levels (AMC dashboard framework): this RTA's own, else the shared default
  const sdDefDirty = sdDef.base !== sdDefSaved.base || sdDef.spread !== sdDefSaved.spread;
  const dirty = !sameValuation(cfg, saved) || sdDefDirty || wDefDirty;
  const rtaName = ds.company.key === "KFINTECH" ? "KFintech" : "CAMS";
  const lv = cfg.sdOwn ?? sdDef;
  const [kBear, kBase, kBull] = sdTrio(lv);
  const ks = [kBear, kBase, kBull];
  const [sdMode, setSdMode] = useState<"own" | "all">("own");
  const shown = sdMode === "own" ? lv : sdDef;
  const setLevels = (patch: Partial<SdLevels>) =>
    sdMode === "own" ? setCfg((c) => ({ ...c, sdOwn: { ...(c.sdOwn ?? sdDef), ...patch } })) : setSdDef({ ...sdDef, ...patch });
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const cfgKey = JSON.stringify(cfg);
  useEffect(() => setSaveMsg(null), [cfgKey, sdDef, wDef]);
  async function save() {
    setSaving(true);
    setSaveMsg(null);
    try {
      const r = await fetch("/api/rta/valuation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ company: ds.company.key, config: cfg, ...(sdDefDirty ? { sdDefault: sdDef } : {}), ...(wDefDirty ? { weightsDefault: wDef } : {}) }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Save failed");
      onSaved(j as SavedValuation);
      if (j.sdDefault) onSdDefSaved(j.sdDefault as SdLevels);
      if (j.weightsDefault) onWDefSaved(j.weightsDefault as WeightsDefault);
      setSaveMsg("Saved for everyone");
    } catch (e) {
      setSaveMsg(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }
  const savedAtTxt = saved.savedAt
    ? new Date(saved.savedAt).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : null;
  const peBand = useMemo(() => bandStats(ds, "pe", bandRange, bandFrom), [ds, bandRange, bandFrom]);
  const psBand = useMemo(() => bandStats(ds, "ps", bandRange, bandFrom), [ds, bandRange, bandFrom]);

  // Target year: FY28 (default), FY29 or FY30. Each year keeps its own PAT / revenue estimates.
  const year = inp.year;
  const fy = `FY${year}`;
  const patK = (year === 28 ? "pat" : `pat${year}`) as TrioKey;
  const revK = (year === 28 ? "rev" : `rev${year}`) as TrioKey;
  const yrsTo27 = year - 27;
  // Base default = the Annual Predictor's PAT / revenue for the year (Quarter Predictor tab, saved assumptions);
  // if it has none (KFintech for now), TTM grown 15% a year. Typed values override.
  const proj = projected[year];
  const fromModel = { pat: proj?.pat != null, rev: proj?.rev != null };
  const patDef = proj?.pat != null ? Math.round(proj.pat) : ttmPat ? Math.round(ttmPat * 1.15 ** (year - 26)) : null;
  const revDef = proj?.rev != null ? Math.round(proj.rev) : ttmRev ? Math.round(ttmRev * 1.15 ** (year - 26)) : null;
  // Bear / Bull follow Base unless typed
  const patIn = inp[patK], revIn = inp[revK];
  const patBase = patIn[1] ?? patDef;
  const revBase = revIn[1] ?? revDef;
  const patArr = [patIn[0] ?? patBase, patBase, patIn[2] ?? patBase];
  const revArr = [revIn[0] ?? revBase, revBase, revIn[2] ?? revBase];
  const shares = inp.shares ?? Number(ttmShares.toFixed(2));
  // grey multiples: the chart band (its window) at the SD levels
  const peBandDef = ks.map((k) => peBand.m + k * peBand.s) as [number, number, number];
  const psBandDef = ks.map((k) => psBand.m + k * psBand.s) as [number, number, number];
  const peX = inp.pe.map((v, i) => v ?? peBandDef[i]);
  const psX = inp.ps.map((v, i) => v ?? psBandDef[i]);
  // Target year -> FY27: FY28 uses the one-year FY27 discount; FY29 / FY30 compound the yearly rate over 2 / 3 years.
  // Everything is priced at FY27: the target-year price is discounted back at one rate a year (1 / 2 / 3 years for FY28 / FY29 / FY30).
  const to27 = (1 + inp.dYr / 100) ** yrsTo27;
  const disc = (target: number) => target / to27;

  const eps = patArr.map((p) => (p && shares ? p / shares : null));
  const rps = revArr.map((r) => (r && shares ? r / shares : null));
  const peT = peX.map((x, i) => (eps[i] ? eps[i]! * x : null));
  const psT = psX.map((x, i) => (rps[i] ? rps[i]! * x : null));

  // Ratio and Best fit: one fit over the shared Period and History AUM avg
  const aums = all.map((r) => r.aum);
  const lastAum = aums[aums.length - 1];
  const todayAum = (n: number) => (n === TODAY_CUSTOM ? (ms.todayAum ?? lastAum) : n === 0 ? lastAum : mean(aums.slice(-n)));
  const fit = useMemo(() => computeFit(all, { range: ms.ratioRange, from: ms.from, ma: ms.ratioMa, aumOnly: true, corr: "levels" }), [all, ms.ratioRange, ms.from, ms.ratioMa]);
  const aumNow = todayAum(ms.ratioToday);
  const todayTxt = ms.ratioToday === TODAY_CUSTOM ? "custom AUM" : ms.ratioToday === 0 ? "last-close AUM" : `${ms.ratioToday}D-avg AUM`;
  const ratioT = fit ? ks.map((k) => (fit.ratioMean + k * fit.ratioSd) * aumNow) : [null, null, null];
  // Best fit: Best fit model = regression target × (1 + k × SD%); Model SD = (mean + k·SD of price ÷ line) × the line's latest value
  const fitTarget = fit ? fit.a + fit.b * aumNow : null;
  const sdPctAuto = fit ? fit.mrSd * 100 : null;
  const sdPct = ms.fitSdPct ?? sdPctAuto;
  const fitT =
    !fit || fitTarget == null
      ? [null, null, null]
      : ms.fitMode === "model"
        ? ks.map((k) => (fit.mrMean + k * fit.mrSd) * fit.modelNow)
        : ks.map((k) => (sdPct == null ? null : fitTarget * (1 + (k * sdPct) / 100)));
  const pe27 = peT.map((v) => (v == null ? null : disc(v)));
  const ps27 = psT.map((v) => (v == null ? null : disc(v)));

  const discTxt = `${inp.dYr}% a year × ${yrsTo27} year${yrsTo27 > 1 ? "s" : ""}`;
  const lvTxt = sdLevelsText(lv);
  const multTxt = (x: number[]) => `${x.map((v) => v.toFixed(1)).join(" / ")}x`;
  const typedTxt = (t: (number | null)[]) => (t.some((v) => v != null) ? " (typed values override the band)" : "");
  type Method = { key: keyof Weights; name: string; sub: string; info: [string, React.ReactNode][]; vals: (number | null)[] };
  const methods: Method[] = [
    {
      key: "ratio",
      name: "Ratio",
      sub: `${periodTxt} · ${fit?.n ?? 0} sessions`,
      info: [
        ["Ratio", `Share price ÷ ${ms.ratioMa}D-avg industry ${basisUnit}`],
        ["Period", `${periodTxt} · ${fit?.n ?? 0} sessions`],
        ["Bear / Base / Bull", `The mean ratio at ${lvTxt}`],
        ["Multiplied by", `Today's ${todayTxt}, ₹${inr(aumNow)} Cr`],
      ],
      vals: ratioT,
    },
    {
      key: "fit",
      name: "Best fit line",
      sub: `R² ${fit ? fit.r2Levels.toFixed(2) : "—"} · ${ms.fitMode === "model" ? "Model SD" : `SD ${sdPct == null ? "—" : sdPct.toFixed(2)}%`}`,
      info:
        ms.fitMode === "model"
          ? [
              ["Line", `Share price vs ${ms.ratioMa}D-avg AUM, fitted on ${periodTxt}`],
              ["Fit", `R² ${fit ? fit.r2Levels.toFixed(2) : "—"} · ${fit?.n ?? 0} sessions`],
              ["Bear / Base / Bull", `Share price ÷ Model at ${lvTxt} (Model SD)`],
              ["Multiplied by", `Today's model value, ₹${inr(fit?.modelNow)}`],
            ]
          : [
              ["Line", `Share price vs ${ms.ratioMa}D-avg AUM, fitted on ${periodTxt}`],
              ["Fit", `R² ${fit ? fit.r2Levels.toFixed(2) : "—"} · ${fit?.n ?? 0} sessions`],
              ["Regression target", `The line at today's ${todayTxt} (₹${inr(aumNow)} Cr): ₹${inr(fitTarget)}`],
              ["SD %", `${sdPct == null ? "—" : sdPct.toFixed(2)}%, ${ms.fitSdPct != null ? "typed" : "1 SD of Share price ÷ Best fit"}`],
              ["Bear / Base / Bull", `Target × (1 + SD level × SD %), at ${lvTxt}`],
            ],
      vals: fitT,
    },
    {
      key: "pe",
      name: "PE",
      sub: multTxt(peX),
      info: [
        ["Formula", `${fy}E PAT × target PE ÷ shares`],
        ["Target PE", `Chart band ${lvTxt} over ${bandTxt}: ${multTxt(peBandDef)}${typedTxt(inp.pe)}`],
        ["Discounted", `To FY27 at ${discTxt}`],
      ],
      vals: pe27,
    },
    {
      key: "ps",
      name: "Mcap / Sales",
      sub: multTxt(psX),
      info: [
        ["Formula", `${fy}E revenue × Mcap / Sales ÷ shares`],
        ["Multiple", `Chart band ${lvTxt} over ${bandTxt}: ${multTxt(psBandDef)}${typedTxt(inp.ps)}`],
        ["Discounted", `To FY27 at ${discTxt}`],
      ],
      vals: ps27,
    },
  ];
  // KFintech sum of the parts: India PAT from the build (AUM growth × yield compression, India opex) × India P/E + net cash,
  // discounted to FY27 like the PE method; International (static revenue × EV / Sales) is the ++ line outside the average.
  const si = sotp?.inputs;
  const bDefs = useMemo(() => buildDefaults(sotp ?? null), [sotp]);
  const build = useMemo(() => runBuild(inp.build, bDefs), [inp.build, bDefs]);
  const setBuild = (f: (b: BuildIn) => BuildIn) => setInp((p) => ({ ...p, build: f(p.build) }));
  const by = build.years.find((r) => r.fy === year)!;
  const corePat = by.pat;
  const corePeDef: [number, number, number] = si ? [si.peLow, (si.peLow + si.peHigh) / 2, si.peHigh] : [40, 42.5, 45];
  const corePeX = inp.corePe.map((v, i) => v ?? corePeDef[i]);
  const netCash = build.netCash;
  const coreT = corePeX.map((x) => (!shares ? null : disc((corePat * x + netCash) / shares)));
  const intlVal = build.intl.find((r) => r.fy === year)!.value;
  const intlT = corePeX.map(() => (!shares ? null : disc(intlVal / shares)));
  if (sotp) {
    methods.push({
      key: "core",
      name: "India P/E (MF RTA + Issuer)",
      sub: multTxt(corePeX),
      info: [
        ["Formula", `${fy}E India PAT × India P/E + net cash, ÷ shares`],
        ["India PAT", `₹${inr(corePat)} Cr from the sum-of-the-parts build`],
        ["Net cash", `₹${inr(netCash)} Cr`],
        ["Discounted", `To FY27 at ${discTxt}; international is the ++ line, outside the average`],
      ],
      vals: coreT,
    });
  }
  const wTotal = w.ratio + w.fit + w.pe + w.ps + (sotp ? w.core : 0);
  const weighted = [0, 1, 2].map((i) => {
    let sum = 0, wt = 0;
    for (const m of methods) {
      const v = m.vals[i];
      if (v == null || w[m.key] === 0) continue;
      sum += v * w[m.key];
      wt += w[m.key];
    }
    return wt ? sum / wt : null;
  });

  // Sell-side triangulation: each broker's FY28–FY30 revenue / PAT vs the dashboard's numbers.
  const brokers = cfg.brokers;
  const setBrokers = (f: (b: Broker[]) => Broker[]) => setCfg((c) => ({ ...c, brokers: f(c.brokers) }));
  const setBroker = (i: number, f: (b: Broker) => Broker) => setBrokers((bs) => bs.map((b, j) => (j === i ? f(b) : b)));
  const baseFor = (y: TargetYear, kind: "pat" | "rev") => {
    const typed = inp[(y === 28 ? kind : `${kind}${y}`) as TrioKey][1];
    if (typed != null) return typed;
    const pv = projected[y]?.[kind];
    if (pv != null) return pv;
    const ttm = kind === "pat" ? ttmPat : ttmRev;
    return ttm ? ttm * 1.15 ** (y - 26) : null;
  };
  const avgOf = (vals: (number | null)[]) => {
    const v = vals.filter((x): x is number => x != null);
    return v.length ? mean(v) : null;
  };
  const brokerAvg = {
    rev: TARGET_YEARS.map((_, i) => avgOf(brokers.map((b) => b.rev[i]))),
    pat: TARGET_YEARS.map((_, i) => avgOf(brokers.map((b) => b.pat[i]))),
    tp: avgOf(brokers.map((b) => b.tp)),
  };
  const modelVals = { rev: TARGET_YEARS.map((y) => projected[y]?.rev ?? null), pat: TARGET_YEARS.map((y) => projected[y]?.pat ?? null) };
  const baseVals = { rev: TARGET_YEARS.map((y) => baseFor(y, "rev")), pat: TARGET_YEARS.map((y) => baseFor(y, "pat")) };
  const epsOf = (p: number | null) => (p == null || !shares ? null : p / shares);
  const flowYears = [27, ...TARGET_YEARS];
  const vsAvg = (v: number | null, a: number | null) => (v == null || a == null || a === 0 ? null : v / a - 1);

  const setTrio = (k: TrioKey, i: number, v: string) =>
    setInp((p) => {
      const t = [...p[k]] as Trio;
      t[i] = num(v);
      return { ...p, [k]: t };
    });

  const MethodTable = ({
    caption,
    rowsTop,
    multLabel,
    k,
    defs,
    targets,
  }: {
    caption: React.ReactNode;
    rowsTop: [string, React.ReactNode, React.ReactNode, React.ReactNode][];
    multLabel: string;
    k: "pe" | "ps";
    defs: [number, number, number];
    targets: (number | null)[];
  }) => (
    <div className="vs-block">
      <p className="vs-cap">{caption}</p>
      <table className="vs-t">
        <thead>
          <tr>
            <th scope="col">CMP ₹{inr(cmp)}</th>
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
          {rowsTop.map(([l, a, b, c]) => (
            <tr key={l}>
              <th scope="row">{l}</th>
              {[a, b, c].map((cell, i) =>
                typeof cell === "string" || typeof cell === "number" ? <td key={i}>{cell}</td> : <td key={i} className="vs-in">{cell}</td>,
              )}
            </tr>
          ))}
          <tr className="vs-mult">
            <th scope="row">{multLabel}</th>
            {[0, 1, 2].map((i) => (
              <td key={i} className="vs-in">
                <input
                  className={`vm-in ${inp[k][i] == null ? "is-band" : ""}`}
                  inputMode="decimal"
                  aria-label={`${multLabel} ${["bear", "base", "bull"][i]}`}
                  placeholder={defs[i].toFixed(1)}
                  value={inp[k][i] ?? ""}
                  onChange={(e) => setTrio(k, i, e.target.value)}
                />
              </td>
            ))}
          </tr>
          <tr className="vs-strong">
            <th scope="row">Price Target {fy}</th>
            {targets.map((t, i) => (
              <td key={i}>{inr(t)}</td>
            ))}
          </tr>
          <tr className="vs-up">
            <th scope="row">Upside</th>
            {targets.map((t, i) => (
              <td key={i}>{t != null && <Chg v={t / cmp - 1} />}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">
              Discount rate p.a. ({fy} → FY27, {yrsTo27} yr{yrsTo27 > 1 ? "s" : ""})
            </th>
            <td>{inp.dYr.toFixed(1)}%</td>
            <td className="vs-in">
              <input className="vm-in" inputMode="decimal" aria-label="Discount rate a year" value={inp.dYr} onChange={(e) => setInp((p) => ({ ...p, dYr: num(e.target.value) ?? 0 }))} />
            </td>
            <td>{inp.dYr.toFixed(1)}%</td>
          </tr>
          <tr className="vs-strong">
            <th scope="row">Target Price FY27</th>
            {targets.map((t, i) => (
              <td key={i}>{t == null ? "—" : inr(disc(t))}</td>
            ))}
          </tr>
          <tr className="vs-up">
            <th scope="row">Upside</th>
            {targets.map((t, i) => (
              <td key={i}>{t != null && <Chg v={disc(t) / cmp - 1} />}</td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );

  const trioInput = (kind: "pat" | "rev", i: number, label: string, follow: number | null) => {
    const k = kind === "pat" ? patK : revK;
    return (
    <input
      className={`vm-in ${i !== 1 && inp[k][i] == null ? "is-band" : ""}`}
      inputMode="decimal"
      aria-label={`${label} ${["bear", "base", "bull"][i]}`}
      placeholder={follow == null ? "—" : String(Math.round(follow))}
      value={inp[k][i] ?? (i === 1 && follow != null ? Math.round(follow) : "")}
      onChange={(e) => setTrio(k, i, e.target.value)}
    />
    );
  };

  const baseInput = (key: "shares", label: string, val: number | null) => (
    <input
      className="vm-in"
      inputMode="decimal"
      aria-label={label}
      placeholder="—"
      value={inp[key] ?? val ?? ""}
      onChange={(e) => setInp((p) => ({ ...p, [key]: num(e.target.value) }))}
    />
  );

  const Bands = ({ b, label }: { b: ReturnType<typeof bandStats>; label: string }) => (
    <div className="space-y-2 rounded-lg border bg-card p-4">
      <p className="text-center text-sm text-foreground/80">
        {ds.company.name} | {label} – {bandFrom ? bandTxt.toLowerCase() : bandRange === "All" ? "since listing" : bandRange === "Jan-23" ? "since Jan-23" : `last ${bandRange}`} ({fmtShort(b.start)} to {fmtShort(ds.asOf)})
      </p>
      <div className="flex flex-wrap justify-center gap-1.5">
        <span className="rounded-full px-2.5 py-0.5 text-xs tabular-nums text-white" style={{ backgroundColor: "rgb(31, 42, 92)" }}>
          Current {b.cur.toFixed(1)}x
        </span>
        <span className="rounded-full px-2.5 py-0.5 text-xs tabular-nums bg-muted text-foreground">Mean {b.m.toFixed(1)}x</span>
        <span className="rounded-full px-2.5 py-0.5 text-xs tabular-nums bg-muted text-foreground">{b.z.toFixed(2)} SD vs mean</span>
        <span className="rounded-full px-2.5 py-0.5 text-xs tabular-nums bg-muted text-foreground">
          ±0.5 SD {(b.m - 0.5 * b.s).toFixed(1)}–{(b.m + 0.5 * b.s).toFixed(1)} · ±1 SD {(b.m - b.s).toFixed(1)}–{(b.m + b.s).toFixed(1)} · ±1.5 SD{" "}
          {(b.m - 1.5 * b.s).toFixed(1)}–{(b.m + 1.5 * b.s).toFixed(1)} · ±2 SD {(b.m - 2 * b.s).toFixed(1)}–{(b.m + 2 * b.s).toFixed(1)}
        </span>
      </div>
      <div className="h-[340px] w-full">
        <BandChart data={b.data} m={b.m} s={b.s} name={label} />
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-6 border-t-[3px]" style={{ borderColor: BAND_COLORS.series }} />
          {label}
        </span>
        {(
          [
            ["Average", BAND_COLORS.avg, ""],
            ["SD+0.5", BAND_COLORS.p05, "border-dotted"],
            ["SD+1", BAND_COLORS.p1, "border-dashed"],
            ["SD+1.5", BAND_COLORS.p15, "border-dotted"],
            ["SD+2", BAND_COLORS.p2, "border-dashed"],
            ["SD-0.5", BAND_COLORS.m05, "border-dotted"],
            ["SD-1", BAND_COLORS.m1, "border-dashed"],
            ["SD-1.5", BAND_COLORS.m15, "border-dotted"],
            ["SD-2", BAND_COLORS.m2, "border-dashed"],
          ] as const
        ).map(([l, c, d]) => (
          <span key={l} className="flex items-center gap-1.5">
            <span className="inline-block w-6 border-t-2" style={{ borderColor: c, borderTopStyle: d === "border-dotted" ? "dotted" : d === "border-dashed" ? "dashed" : "solid" }} />
            {l}
          </span>
        ))}
      </div>
    </div>
  );


  return (
    <>
      <section className="pl-panel vm" aria-label="Valuation" style={{ marginBottom: 16 }}>
        <Band title={`Valuation · ${fy}E`} unit="Bear / Base / Bull · income ₹ Cr · targets ₹ per share">
          <span className="vm-savebar">
            <span className="vm-savenote">{saveMsg ?? (dirty ? "Unsaved changes" : savedAtTxt ? `Saved for everyone · ${savedAtTxt}` : "Default inputs")}</span>
            <button type="button" className="vm-savebtn" disabled={!dirty || saving} onClick={save}>
              {saving ? "Saving..." : "Save"}
            </button>
          </span>
        </Band>
        <div className="vm-yearbar">
          <span className="vm-yearlbl">Target year</span>
          <div className="vm-seg" role="group" aria-label="Target year">
            {TARGET_YEARS.map((y) => (
              <button key={y} type="button" aria-pressed={year === y} onClick={() => setInp((p) => ({ ...p, year: y as TargetYear }))}>
                FY{y}
              </button>
            ))}
          </div>
          <span className="vm-yearnote">
            {`${fy} target ÷ (1 + ${inp.dYr}%)${yrsTo27 > 1 ? `^${yrsTo27}` : ""} → FY27 price`}
          </span>
        </div>
        <div className="vs-grid">
          {MethodTable({
            caption: (
              <>
                <b>PE method</b> {fy}E PAT × target PE ÷ shares, discounted to FY27
              </>
            ),
            rowsTop: [
              [`PAT ${fy}E (₹ Cr)`, trioInput("pat", 0, `PAT ${fy}E`, patBase), trioInput("pat", 1, `PAT ${fy}E`, patDef), trioInput("pat", 2, `PAT ${fy}E`, patBase)],
              ["Shares (Cr)", shares.toFixed(2), baseInput("shares", "Shares (Cr)", shares), shares.toFixed(2)],
              [`EPS ${fy}E (₹)`, eps[0]?.toFixed(1) ?? "—", eps[1]?.toFixed(1) ?? "—", eps[2]?.toFixed(1) ?? "—"],
            ],
            multLabel: "PE (x)",
            k: "pe",
            defs: peBandDef,
            targets: peT,
          })}
          {MethodTable({
            caption: (
              <>
                <b>Mcap / Sales method</b> {fy}E revenue × Mcap / Sales multiple ÷ shares, discounted to FY27
              </>
            ),
            rowsTop: [
              [`Revenue ${fy}E (₹ Cr)`, trioInput("rev", 0, `Revenue ${fy}E`, revBase), trioInput("rev", 1, `Revenue ${fy}E`, revDef), trioInput("rev", 2, `Revenue ${fy}E`, revBase)],
              ["Shares (Cr)", shares.toFixed(2), baseInput("shares", "Shares (Cr)", shares), shares.toFixed(2)],
              [`Revenue / share ${fy}E (₹)`, rps[0]?.toFixed(1) ?? "—", rps[1]?.toFixed(1) ?? "—", rps[2]?.toFixed(1) ?? "—"],
            ],
            multLabel: "Mcap / Sales (x)",
            k: "ps",
            defs: psBandDef,
            targets: psT,
          })}
        </div>
        <p className="aa-note" style={{ padding: "0px 12px 12px" }}>
          Every white cell is editable: PAT, revenue and shares, the PE and Mcap / Sales multiples, and the discount rates (plus the weights and settings in
          the Target Price table below). Edits apply to your screen straight away; <b>Save</b>{" "}stores them for everyone. Blank Bear / Bull PAT and revenue
          follow Base. Each target year (FY28 / FY29 / FY30) keeps its own PAT and revenue. Base{" "}
          {fromModel.pat && fromModel.rev ? (
            <>
              PAT and revenue default to the <b>Annual Predictor</b> (Quarter Predictor tab, simple AUM growth method, saved assumptions): {fy}E PAT ₹{inr(proj?.pat)}{" "}Cr, revenue ₹
              {inr(proj?.rev)}{" "}Cr
            </>
          ) : (
            <>
              PAT and revenue default to TTM × 1.15² / 1.15³ / 1.15⁴ (TTM PAT ₹{inr(ttmPat)} Cr, TTM revenue ₹{inr(ttmRev)}{" "}Cr from the Ace Equity multiples)
              {fromModel.rev && <>; revenue from the Annual Predictor (₹{inr(proj?.rev)} Cr)</>}
            </>
          )}{" "}
          until typed; clear a typed Base to go back to it. Grey PE and Mcap / Sales multiples are the chart band ({bandTxt}) at the SD levels set in Target Price ({sdLevelsText(lv)}); type to override, clear to go back to the
          band. Upsides use the last close.
        </p>
      </section>

      {sotp && (
        <KfinSotpPanel
          sotp={sotp}
          inputs={inp.build}
          setInputs={setBuild}
          defs={bDefs}
          build={build}
          year={year}
          shares={shares}
          cmp={cmp}
          pe={corePeX}
          disc={disc}
          discTxt={discTxt}
          dirty={dirty}
        />
      )}

      <section className="pl-panel vm" aria-label="Predictor flow" style={{ marginBottom: 16 }}>
        <Band title="From the predictor" unit="₹ Cr · EPS ₹ · simple industry AUM growth path" />
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col"></th>
                {flowYears.map((y) => (
                  <th key={y} scope="col" className={y === year ? "is-cur" : ""}>
                    FY{y}E
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Revenue (Annual Predictor)</th>
                {flowYears.map((y) => (
                  <td key={y}>{inr(projected[y]?.rev)}</td>
                ))}
              </tr>
              <tr className="ms-strong">
                <th scope="row">PAT (Annual Predictor)</th>
                {flowYears.map((y) => (
                  <td key={y}>{inr(projected[y]?.pat)}</td>
                ))}
              </tr>
              <tr className="ms-strong">
                <th scope="row">EPS (Annual Predictor, ₹)</th>
                {flowYears.map((y) => (
                  <td key={y} className="ms-yield">{inr(projected[y]?.eps, 2)}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">PAT used in Valuation (Base)</th>
                {flowYears.map((y) => (
                  <td key={y}>{y === 27 ? "" : inr(baseFor(y as TargetYear, "pat"))}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">EPS used in Valuation (Base ÷ {inr(shares, 2)} Cr shares, ₹)</th>
                {flowYears.map((y) => (
                  <td key={y}>{y === 27 ? "" : inr(epsOf(baseFor(y as TargetYear, "pat")), 2)}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
          FY27E is the Quarter Predictor (2 reported quarters + 2 estimates). FY28E–FY30E always come from the Annual Predictor&apos;s simple industry AUM growth
          method (growth rate set there), whichever method that tab is showing. The predictor&apos;s EPS uses its share count (latest PAT ÷ EPS); the Valuation
          rows use the Shares input above. A typed Base PAT in the Valuation table overrides the predictor for that year.
        </p>
      </section>

      <section className="pl-panel vm" aria-label="Sell-side triangulation" style={{ marginBottom: 16 }}>
        <Band title="Sell-side triangulation" unit="₹ Cr · FY28E / FY29E / FY30E · target price ₹ per share">
          <span className="vm-savebar">
            <span className="vm-savenote">{dirty ? "Unsaved changes · Save at the top" : "Saved with the Valuation inputs"}</span>
          </span>
        </Band>
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t ss-t">
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>
                  Broker
                </th>
                <th scope="colgroup" colSpan={TARGET_YEARS.length} className="ss-grp">
                  Revenue (₹ Cr)
                </th>
                <th scope="colgroup" colSpan={TARGET_YEARS.length} className="ss-grp">
                  PAT (₹ Cr)
                </th>
                <th scope="colgroup" colSpan={TARGET_YEARS.length} className="ss-grp">
                  EPS (₹)
                </th>
                <th scope="col" rowSpan={2}>
                  Target price (₹)
                </th>
                <th scope="col" rowSpan={2}>
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
              <tr>
                {["r", "p", "e"].map((k) =>
                  TARGET_YEARS.map((y, j) => (
                    <th key={`${k}${y}`} scope="col" className={j === 0 ? "ss-first" : undefined}>
                      FY{y}E
                    </th>
                  )),
                )}
              </tr>
            </thead>
            <tbody>
              {brokers.map((b, i) => (
                <tr key={i}>
                  <th scope="row">
                    <input className="vm-in ss-name" aria-label={`Broker ${i + 1} name`} value={b.name} maxLength={40} onChange={(e) => setBroker(i, (x) => ({ ...x, name: e.target.value }))} />
                  </th>
                  {(["rev", "pat"] as const).map((kind) =>
                    TARGET_YEARS.map((y, j) => (
                      <td key={`${kind}${y}`} className="vs-in">
                        <input
                          className="vm-in"
                          inputMode="decimal"
                          aria-label={`${b.name || `Broker ${i + 1}`} ${kind === "rev" ? "revenue" : "PAT"} FY${y}`}
                          placeholder="—"
                          value={b[kind][j] ?? ""}
                          onChange={(e) =>
                            setBroker(i, (x) => {
                              const t = [...x[kind]] as Broker["rev"];
                              t[j] = num(e.target.value);
                              return { ...x, [kind]: t };
                            })
                          }
                        />
                      </td>
                    )),
                  )}
                  {b.pat.map((p, j) => (
                    <td key={`e${j}`}>{inr(epsOf(p), 2)}</td>
                  ))}
                  <td className="vs-in">
                    <input
                      className="vm-in"
                      inputMode="decimal"
                      aria-label={`${b.name || `Broker ${i + 1}`} target price`}
                      placeholder="—"
                      value={b.tp ?? ""}
                      onChange={(e) => setBroker(i, (x) => ({ ...x, tp: num(e.target.value) }))}
                    />
                  </td>
                  <td>
                    <button type="button" className="ss-del" aria-label={`Remove ${b.name || `broker ${i + 1}`}`} onClick={() => setBrokers((bs) => bs.filter((_, j) => j !== i))}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
              <tr className="ms-strong ss-sum">
                <th scope="row">Broker average</th>
                {[...brokerAvg.rev, ...brokerAvg.pat].map((v, i) => (
                  <td key={i}>{inr(v)}</td>
                ))}
                {brokerAvg.pat.map((v, i) => (
                  <td key={`e${i}`}>{inr(epsOf(v), 2)}</td>
                ))}
                <td>{brokerAvg.tp == null ? "—" : <>₹{inr(brokerAvg.tp)} <Chg v={brokerAvg.tp / cmp - 1} /></>}</td>
                <td />
              </tr>
              <tr className="ss-sum">
                <th scope="row">Dashboard model (Annual Predictor)</th>
                {[...modelVals.rev, ...modelVals.pat].map((v, i) => (
                  <td key={i}>{inr(v)}</td>
                ))}
                {TARGET_YEARS.map((y) => (
                  <td key={`e${y}`}>{inr(projected[y]?.eps, 2)}</td>
                ))}
                <td>{weighted[1] == null ? "—" : <>₹{inr(weighted[1])} <small>(Base FY27)</small></>}</td>
                <td />
              </tr>
              <tr className="ss-sum">
                <th scope="row">vs broker average</th>
                {[...modelVals.rev.map((v, i) => vsAvg(v, brokerAvg.rev[i])), ...modelVals.pat.map((v, i) => vsAvg(v, brokerAvg.pat[i]))].map((v, i) => (
                  <td key={i}>{v == null ? "—" : <Chg v={v} />}</td>
                ))}
                {TARGET_YEARS.map((y, i) => {
                  const v = vsAvg(projected[y]?.eps ?? null, epsOf(brokerAvg.pat[i]));
                  return <td key={`e${y}`}>{v == null ? "—" : <Chg v={v} />}</td>;
                })}
                <td>{weighted[1] == null || brokerAvg.tp == null ? "—" : <Chg v={weighted[1] / brokerAvg.tp - 1} />}</td>
                <td />
              </tr>
              <tr className="ss-sum">
                <th scope="row">Valuation Base (as used above)</th>
                {[...baseVals.rev, ...baseVals.pat].map((v, i) => (
                  <td key={i}>{inr(v)}</td>
                ))}
                {baseVals.pat.map((v, i) => (
                  <td key={`e${i}`}>{inr(epsOf(v), 2)}</td>
                ))}
                <td />
                <td />
              </tr>
              <tr className="ss-sum">
                <th scope="row">Base vs broker average</th>
                {[...baseVals.rev.map((v, i) => vsAvg(v, brokerAvg.rev[i])), ...baseVals.pat.map((v, i) => vsAvg(v, brokerAvg.pat[i]))].map((v, i) => (
                  <td key={i}>{v == null ? "—" : <Chg v={v} />}</td>
                ))}
                {baseVals.pat.map((v, i) => {
                  const d = vsAvg(v, brokerAvg.pat[i]);
                  return <td key={`e${i}`}>{d == null ? "—" : <Chg v={d} />}</td>;
                })}
                <td />
                <td />
              </tr>
            </tbody>
          </table>
        </div>
        <div className="aa-controls" style={{ paddingTop: 8 }}>
          <button type="button" className="aa-btn" disabled={brokers.length >= MAX_BROKERS} onClick={() => setBrokers((bs) => [...bs, blankBroker(`Broker ${bs.length + 1}`)])}>
            + Add broker
          </button>
        </div>
        <p className="aa-note" style={{ padding: "0 12px 12px" }}>
          Type each broker&apos;s revenue and PAT (₹ Cr) and target price; rename or remove rows as needed. Averages skip blank cells. The dashboard model is the
          Annual Predictor (Quarter Predictor tab, saved assumptions); the Valuation Base is what the tables above use (typed Base, else the model). Brokers are
          saved with the Valuation inputs (Save at the top) for everyone. Broker target prices are usually 12-month; the dashboard&apos;s is the Base weighted FY27
          price from the Target Price table.
        </p>
      </section>

      <div className="aa-reused">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background p-3">
            <span className="text-sm font-semibold">Valuation bands · PE and Mcap / Sales</span>
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">RTA</span>
                <span className="max-w-xs truncate rounded-md border bg-card px-2 py-1 text-xs text-foreground">{ds.company.name}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">Valuation range</span>
                <RangeButtons
                  value={bandRange}
                  onChange={setBandRange}
                  label="Valuation range"
                  from={{ value: bandFrom, set: (d) => setCfg((c) => ({ ...c, bandFrom: d })), max: ds.asOf }}
                />
              </div>
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Bands b={peBand} label="TTM PE (x)" />
            <Bands b={psBand} label="Mcap / Sales (x)" />
          </div>
          <p className="text-xs text-muted-foreground">
            Consolidated TTM multiples from the Ace Equity file (data to {fmtShort(ds.asOf)}); standalone used where consolidated is missing.
          </p>
        </div>
      </div>

      <section className="pl-panel vm" aria-label="Target price" style={{ marginTop: 16 }}>
        <Band title="Target Price" unit={`₹ per share · vs last close ₹${inr(cmp, 2)}`} />
        <div className="vm-grid">
          <table className="vm-t">
            <thead>
              <tr>
                <th scope="col">Method</th>
                <th scope="col" className="vm-wcol">
                  Weight
                </th>
                <th scope="col">Bear</th>
                <th scope="col">Base</th>
                <th scope="col">Bull</th>
              </tr>
            </thead>
            <tbody>
              {methods.map((m) => (
                <tr key={m.key}>
                  <th scope="row">
                    <b>{m.name}</b>
                    <Info label={m.name} rows={m.info} />
                    <span className="vm-sub">{m.sub}</span>
                  </th>
                  <td className="vm-wcol">
                    <select
                      className="vm-sel vm-w"
                      aria-label={`${m.name} weight${m.key !== "core" && wMode === "all" ? " (default for all RTAs)" : ""}`}
                      value={shownW[m.key]}
                      onChange={(e) => setWeight(m.key, Number(e.target.value))}
                    >
                      {WEIGHT_OPTS.map((o) => (
                        <option key={o} value={o}>
                          {o}%
                        </option>
                      ))}
                    </select>
                  </td>
                  {m.vals.map((v, i) => (
                    <td key={i} className="vm-c">
                      <span className="vm-p">{inr(v)}</span>
                      {v != null && <Chg v={v / cmp - 1} />}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="vm-avg">
                <th scope="row">
                  <b>Weighted average</b>
                  <Info
                    label="Weighted average"
                    rows={[
                      ["Weights used", `Ratio ${w.ratio}% · Best fit line ${w.fit}% · PE ${w.pe}% · Mcap / Sales ${w.ps}%${sotp ? ` · India P/E ${w.core}%` : ""}`],
                      ["Rule", "A method with no value is left out; the others are scaled up to 100%"],
                    ]}
                  />
                  <span className="vm-sub">{cfg.weightsOwn ? `${rtaName}'s own weights` : "Default weights"}</span>
                </th>
                <td className="vm-wcol">
                  <span className={`vm-total ${wTotal === 100 ? "vm-total--ok" : "vm-total--off"}`}>{wTotal}%</span>
                </td>
                {weighted.map((v, i) => (
                  <td key={i} className="vm-c">
                    <span className="vm-p">{inr(v)}</span>
                    {v != null && <Chg v={v / cmp - 1} />}
                  </td>
                ))}
              </tr>
              {sotp && (
                <tr>
                  <th scope="row">
                    <b>++ International (upside, not in the average)</b>
                    <Info
                      label="International"
                      rows={[
                        ["Revenue", `${fy}E ₹${inr(build.intl.find((r) => r.fy === year)!.rev)} Cr (TTM ₹${inr(build.intlBase)} Cr growing ${inp.build.intlG}% a year)`],
                        ["Value", `× ${inp.build.intlEvs}x EV / Sales = ₹${inr(intlVal)} Cr, ÷ shares`],
                        ["Discounted", `To FY27 at ${discTxt}`],
                      ]}
                    />
                    <span className="vm-sub">{inp.build.intlEvs}x EV / Sales · not in the average</span>
                  </th>
                  <td className="vm-wcol" />
                  {intlT.map((v, i) => (
                    <td key={i} className="vm-c">
                      <span className="vm-p">{v == null ? "—" : `+${inr(v)}`}</span>
                      {v != null && coreT[i] != null && <small style={{ display: "block", color: "var(--pl-color-text-muted)" }}>India + intl ₹{inr(coreT[i]! + v)}</small>}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
          <table className="vm-t vm-inputs">
            <colgroup>
              <col className="vm-col-label" />
              <col />
              <col />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" colSpan={4}>
                  Settings
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className="vm-grp">
                <td colSpan={4}>SD levels · all methods</td>
              </tr>
              <tr>
                <th scope="row">
                  Apply to
                  <Info label="Apply to" rows="Whether a change here sets this RTA's own SD levels, or the default that every RTA without its own levels follows." />
                </th>
                <td colSpan={3}>
                  <div className="vm-seg" role="group" aria-label="SD levels apply to">
                    {(
                      [
                        ["own", rtaName],
                        ["all", "All RTAs (default)"],
                      ] as const
                    ).map(([v, l]) => (
                      <button key={v} type="button" aria-pressed={sdMode === v} onClick={() => setSdMode(v)}>
                        {l}
                      </button>
                    ))}
                  </div>
                </td>
              </tr>
              <tr>
                <th scope="row">
                  Base
                  <Info label="Base" rows="How many SD from the mean the Base case sits." />
                </th>
                <td colSpan={3}>
                  <select className="vm-sel" aria-label="Base SD level" value={shown.base} onChange={(e) => setLevels({ base: Number(e.target.value) })}>
                    {SD_BASES.map((b) => (
                      <option key={b} value={b}>
                        {sdText(b)}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
              <tr>
                <th scope="row">
                  Bear / Bull
                  <Info label="Bear / Bull" rows={`How far Bear and Bull sit either side of Base, in SD. Now: ${sdLevelsText(shown)}.`} />
                </th>
                <td colSpan={3}>
                  <select className="vm-sel" aria-label="Bear / Bull spread (SD)" value={shown.spread} onChange={(e) => setLevels({ spread: Number(e.target.value) })}>
                    {SD_SPREADS.map((x) => (
                      <option key={x} value={x}>
                        ± {x}{" "}SD
                      </option>
                    ))}
                  </select>{" "}
                  <small>{sdLevelsText(shown)}</small>
                </td>
              </tr>
              <tr className="vm-ro">
                <td colSpan={4}>
                  <small>
                    {sdMode === "own"
                      ? cfg.sdOwn
                        ? `${rtaName}: own levels (${sdLevelsText(cfg.sdOwn)}) · default ${sdLevelsText(sdDef)}`
                        : `${rtaName} follows the default (${sdLevelsText(sdDef)}); changing the levels here gives it its own`
                      : `The default for every RTA without its own levels (${sdLevelsText(sdDef)})`}
                  </small>
                  <Info
                    label="SD levels"
                    rows="Applies to every method: the Ratio's mean ratio, Best fit's Bear / Base / Bull and the grey PE / Mcap / Sales multiples. Saved for everyone with Save."
                  />
                  {sdMode === "own" && cfg.sdOwn && (
                    <>
                      {" "}
                      <button type="button" className="rounded-md border px-2 py-0.5 text-xs" onClick={() => setCfg((c) => ({ ...c, sdOwn: null }))}>
                        Back to default
                      </button>
                    </>
                  )}
                </td>
              </tr>
              <tr className="vm-grp">
                <td colSpan={4}>Weights</td>
              </tr>
              <tr>
                <th scope="row">
                  Apply to
                  <Info
                    label="Apply to (weights)"
                    title="Apply to"
                    rows="Whether a change to the Weight column sets this RTA's own weights, or the default that every RTA without its own weights follows. India P/E (KFintech only) is always KFintech's own."
                  />
                </th>
                <td colSpan={3}>
                  <div className="vm-seg" role="group" aria-label="Weights apply to">
                    {(
                      [
                        ["own", rtaName],
                        ["all", "All RTAs (default)"],
                      ] as const
                    ).map(([v, l]) => (
                      <button key={v} type="button" aria-pressed={wMode === v} onClick={() => setWMode(v)}>
                        {l}
                      </button>
                    ))}
                  </div>
                </td>
              </tr>
              <tr className="vm-ro">
                <td colSpan={4}>
                  <small>
                    {wMode === "own"
                      ? cfg.weightsOwn
                        ? `${rtaName}: own weights (${w.ratio} / ${w.fit} / ${w.pe} / ${w.ps}) · default ${wDef.ratio} / ${wDef.fit} / ${wDef.pe} / ${wDef.ps}`
                        : `${rtaName} follows the default, ${wDef.ratio} / ${wDef.fit} / ${wDef.pe} / ${wDef.ps}`
                      : `The default for every RTA without its own weights, ${wDef.ratio} / ${wDef.fit} / ${wDef.pe} / ${wDef.ps}`}
                  </small>
                  <Info
                    label="Weights"
                    rows={`Ratio / Best fit / PE / Mcap-Sales, in %, set in the Weight column. ${rtaName} ${cfg.weightsOwn ? "has its own weights" : `follows the default (${wDef.ratio} / ${wDef.fit} / ${wDef.pe} / ${wDef.ps})`}; changing a weight with ${rtaName} selected gives it its own. Saved for everyone with Save.`}
                  />
                  {wMode === "own" && cfg.weightsOwn && (
                    <>
                      {" "}
                      <button type="button" className="rounded-md border px-2 py-0.5 text-xs" onClick={() => setCfg((c) => ({ ...c, weightsOwn: false }))}>
                        Back to default
                      </button>
                    </>
                  )}
                </td>
              </tr>
              <tr className="vm-grp">
                <td colSpan={4}>Ratio and Best fit</td>
              </tr>
              <tr>
                <th scope="row">
                  Period
                  <Info
                    label="Period"
                    rows="One period for both methods: the window the Ratio's mean and SD are taken over, and the window the Best fit line is fitted on. Pick a preset or a start date."
                  />
                </th>
                <td colSpan={3}>
                  <Seg
                    value={ms.ratioRange}
                    onChange={(v) => setShared({ range: v })}
                    label="Ratio and Best fit period"
                    from={{ value: ms.from, set: (d) => setMs((m) => ({ ...m, from: d })), max: ds.asOf }}
                  />
                </td>
              </tr>
              <tr>
                <th scope="row">
                  History AUM avg
                  <Info label="History AUM avg" rows="In days. One setting for both methods: the Ratio's mean and SD are built on this AUM average, and the Best fit line is fitted on it." />
                </th>
                <td colSpan={3}>
                  <input
                    className="vm-in"
                    inputMode="numeric"
                    aria-label="History AUM average (days)"
                    value={ms.ratioMa}
                    onChange={(e) => setShared({ ma: Math.max(1, Math.min(250, num(e.target.value) ?? 1)) })}
                  />{" "}
                  <small>days</small>
                </td>
              </tr>
              <tr>
                <th scope="row">
                  Today&apos;s AUM
                  <Info
                    label="Today's AUM"
                    rows={`The Ratio multiplies its mean ratio by this AUM; Best fit model reads its line at it, the regression target (Model SD uses the line's own latest value). Custom takes one AUM for ${rtaName} (₹ Cr, ${basisUnit}), used by both.`}
                  />
                </th>
                <td colSpan={3}>
                  <div className="vm-seg" role="group" aria-label="Today's AUM">
                    {TODAY_OPTS.map((o) => (
                      <button
                        key={o.v}
                        type="button"
                        aria-pressed={ms.ratioToday === o.v}
                        onClick={() =>
                          o.v === TODAY_CUSTOM
                            ? setMs((m) => ({ ...m, ratioToday: TODAY_CUSTOM, fitToday: TODAY_CUSTOM, todayAum: m.todayAum ?? Math.round(lastAum) }))
                            : setShared({ today: o.v })
                        }
                      >
                        {o.l}
                      </button>
                    ))}
                  </div>
                  {ms.ratioToday === TODAY_CUSTOM && (
                    <div className="vm-inline" style={{ marginTop: 6 }}>
                      <span>₹</span>
                      <input
                        className="vm-in"
                        inputMode="decimal"
                        aria-label={`Custom today's AUM for ${rtaName} (₹ Cr)`}
                        placeholder={String(Math.round(lastAum))}
                        value={ms.todayAum ?? ""}
                        onChange={(e) => setMs((m) => ({ ...m, todayAum: num(e.target.value) }))}
                      />
                      <small>Cr · last close ₹{inr(lastAum)} Cr</small>
                    </div>
                  )}
                </td>
              </tr>
              <tr className="vm-grp">
                <td colSpan={4}>Best fit</td>
              </tr>
              <tr>
                <th scope="row">
                  Bear / Base / Bull from
                  <Info
                    label="Bear / Base / Bull from"
                    rows={[
                      ["Best fit model", "The regression target (the line at today's AUM) × (1 + SD level × SD %)"],
                      ["Model SD", "The mean of Share price ÷ Best fit, ± SD levels of it, × the line's own latest value"],
                    ]}
                  />
                </th>
                <td colSpan={3}>
                  <div className="vm-seg" role="group" aria-label="Best fit Bear / Base / Bull from">
                    {FIT_MODES.map((o) => (
                      <button key={o.v} type="button" aria-pressed={ms.fitMode === o.v} onClick={() => setMs((m) => ({ ...m, fitMode: o.v }))}>
                        {o.l}
                      </button>
                    ))}
                  </div>
                </td>
              </tr>
              <tr>
                <th scope="row">
                  SD % (1 SD)
                  <Info
                    label="SD % (1 SD)"
                    rows={`Best fit model's 1 SD move: the SD of Share price ÷ Best fit over the Period and History AUM avg above (${sdPctAuto == null ? "—" : `${sdPctAuto.toFixed(2)}%`} for ${rtaName}). Type a % to use your own; clear it to go back to the auto value. Not used on Model SD.`}
                  />
                </th>
                <td colSpan={3}>
                  <div className="vm-inline">
                    <input
                      className={`vm-in ${ms.fitSdPct == null ? "is-band" : ""}`}
                      inputMode="decimal"
                      aria-label="Best fit SD % (1 SD)"
                      disabled={ms.fitMode === "model"}
                      placeholder={sdPctAuto == null ? "—" : sdPctAuto.toFixed(2)}
                      value={ms.fitSdPct ?? ""}
                      onChange={(e) => setMs((m) => ({ ...m, fitSdPct: num(e.target.value) }))}
                    />
                    <small>% · {ms.fitSdPct == null ? "auto" : "typed"}</small>
                  </div>
                </td>
              </tr>
              {sotp && (
                <>
                  <tr className="vm-grp">
                    <td colSpan={4}>India P/E (MF RTA + Issuer)</td>
                  </tr>
                  <tr>
                    <th scope="row">
                      P/E (x)
                      <Info label="India P/E" rows={`Bear / Base / Bull; blank = workbook ${corePeDef[0]}x / ${corePeDef[1]}x / ${corePeDef[2]}x`} />
                    </th>
                    {[0, 1, 2].map((i) => (
                      <td key={i}>
                        <input
                          className="vm-in"
                          inputMode="decimal"
                          aria-label={`India P/E ${["Bear", "Base", "Bull"][i]}`}
                          placeholder={String(corePeDef[i])}
                          value={inp.corePe[i] ?? ""}
                          onChange={(e) => {
                            const n = num(e.target.value);
                            setInp((p) => ({ ...p, corePe: p.corePe.map((x, j) => (j === i ? n : x)) as typeof p.corePe }));
                          }}
                        />
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">
                      India PAT {fy}E
                      <Info label="India PAT" rows="From the sum-of-the-parts build above" />
                    </th>
                    <td colSpan={3}>₹{inr(corePat)} Cr</td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "0px 12px 12px" }}>
          Every setting here is shared: Save at the top stores it for everyone. PE, Mcap / Sales, PAT, revenue, shares, the target year and discount rates are
          edited in the Valuation tables at the top.
        </p>
      </section>
    </>
  );
}
