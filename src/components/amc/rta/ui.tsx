"use client";
// Small building blocks that reproduce the AMC Analytics markup 1:1
// (class names come from app/styles/analytics.css and shell.css).
import type { ReactNode } from "react";
import type { CorrMode, Fit, FitSettings } from "@/lib/rta/fit";
import { CORR_MODES } from "@/lib/rta/fit";
import { strength } from "@/lib/rta/fit";
import { pct, RANGE_LABEL, RANGES, type Range } from "@/lib/rta/stats";

export function Chg({ v, dp = 1 }: { v: number | null | undefined; dp?: number }) {
  if (v == null || !isFinite(v)) return null;
  const cls = v > 0.00005 ? "pl-chg--pos" : v < -0.00005 ? "pl-chg--neg" : "pl-chg--neu";
  return <span className={`pl-chg ${cls}`}>{pct(v, dp)}</span>;
}

export function Band({ title, unit, children }: { title: string; unit?: string; children?: ReactNode }) {
  return (
    <div className="pl-band">
      {title} {unit && <span className="pl-band-unit">{unit}</span>}
      {children}
    </div>
  );
}

export function Kv({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <table className="aa-kv">
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}>
            <th scope="row">{k}</th>
            <td>{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const btnOn = "rounded-md bg-foreground px-2 py-1 text-xs text-background";
const btnOff = "rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground";

export function RangeButtons({ value, onChange, label = "Date range" }: { value: Range; onChange: (r: Range) => void; label?: string }) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      {RANGES.map((r) => (
        <button key={r} type="button" aria-pressed={value === r} className={value === r ? btnOn : btnOff} onClick={() => onChange(r)}>
          {RANGE_LABEL[r]}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ options, value, onChange, label }: { options: { v: string; l: string }[]; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} type="button" aria-pressed={value === o.v} className={value === o.v ? btnOn : btnOff} onClick={() => onChange(o.v)}>
          {o.l}
        </button>
      ))}
    </div>
  );
}

export function Seg({ value, onChange, label }: { value: Range; onChange: (r: Range) => void; label: string }) {
  return (
    <div className="vm-seg" role="group" aria-label={label}>
      {RANGES.map((r) => (
        <button key={r} type="button" aria-pressed={value === r} onClick={() => onChange(r)}>
          {RANGE_LABEL[r]}
        </button>
      ))}
    </div>
  );
}

export function FitBar({
  s,
  set,
  showAumOnly,
  savedNote,
  onSave,
  dirty,
  aum,
}: {
  aum?: { value: string; set: (v: string) => void; options: { v: string; l: string }[] };
  s: FitSettings;
  set: (p: Partial<FitSettings>) => void;
  showAumOnly: boolean;
  savedNote: string;
  onSave: () => void;
  dirty: boolean;
}) {
  return (
    <div className="aa-fitbar" role="toolbar" aria-label="Ratio and Regression settings" style={{ top: 57 }}>
      {aum && (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground" title="Industry AUM the price is fitted against. Also drives the AUM Predictor, Quarter Predictor and Valuation Model.">
          AUM
          <Toggle label="AUM basis" value={aum.value} onChange={aum.set} options={aum.options} />
        </span>
      )}
      <RangeButtons value={s.range} onChange={(range) => set({ range })} />
      <label htmlFor="aa-fit-ma" className="flex items-center gap-1.5 text-xs text-muted-foreground">
        Moving avg (days)
        <input
          id="aa-fit-ma"
          min={1}
          max={250}
          inputMode="numeric"
          className="h-7 w-16 rounded-md border bg-background px-2 text-xs text-foreground"
          type="number"
          value={s.ma}
          onChange={(e) => {
            const v = Math.max(1, Math.min(250, Number(e.target.value) || 1));
            set({ ma: v });
          }}
        />
      </label>
      {showAumOnly && (
        <label
          htmlFor="aa-aum-only-avg"
          title="Moving avg applies only to AUM; the ratio uses each day's raw share price instead of an averaged one"
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
        >
          <input id="aa-aum-only-avg" className="h-3.5 w-3.5" type="checkbox" checked={s.aumOnly} onChange={(e) => set({ aumOnly: e.target.checked })} />
          AUM-only avg
        </label>
      )}
      <span
        className="flex items-center gap-1.5 text-xs text-muted-foreground"
        title="What the correlation tiles measure. Levels: price vs AUM moving average (trend-driven). Daily % chg: day-to-day % change of the n-day average price vs the n-day average AUM (n = Moving avg days)."
      >
        Correlation
        <Toggle label="Correlation basis" value={s.corr} onChange={(v) => set({ corr: v as CorrMode })} options={CORR_MODES.map((m) => ({ v: m.v, l: m.l }))} />
      </span>
      <span className="aa-fitbar-sep" aria-hidden="true" />
      <button type="button" className="aa-btn" disabled={!dirty} onClick={onSave}>
        Save as default
      </button>
      <span className="text-xs text-muted-foreground">{savedNote}</span>
    </div>
  );
}

const MODE_NOTE: Record<CorrMode, string> = { levels: "levels", daily: "daily % chg" };

export function FitTiles({ fit, mode }: { fit: Fit; mode: CorrMode }) {
  const st = strength(fit.r);
  const sign = fit.r >= 0 ? "+" : "−";
  return (
    <div className="min-w-0 border-t pt-3 md:border-t-0 md:border-l md:pt-0 md:pl-4">
      <div>
        <div className="aa-fit-k">Fit at these settings</div>
        <div className="aa-fitgrid" role="group" aria-label="Fit statistics">
          <div className="aa-fit-tile">
            <div className="aa-fit-k">Correlation (r)</div>
            <div className={`aa-fit-v ${fit.r >= 0 ? "aa-fit-pos" : "aa-fit-neg"}`}>
              {sign}
              {Math.abs(fit.r * 100).toFixed(1)}%
            </div>
            <div className="aa-fit-s">
              <span className={`aa-fit-badge ${st.cls}`}>{st.label}</span>{" "}
              {MODE_NOTE[mode]}{mode === "daily" ? `, ${fit.ma}D avg of both` : ""} · {fit.corrN} {mode === "daily" ? "days" : "sessions"}
            </div>
          </div>
          <div className="aa-fit-tile">
            <div className="aa-fit-k">R²</div>
            <div className="aa-fit-v">{(fit.r2 * 100).toFixed(1)}%</div>
            <div className="aa-fit-s">of the price move explained</div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Below/above wording with the same green/red convention as the AMC tracker. */
export function GapWord({ gap }: { gap: number }) {
  const below = gap < 0;
  return (
    <span className={`font-semibold ${below ? "text-emerald-600" : "text-red-600"}`}>
      {Math.abs(gap * 100).toFixed(2)}% {below ? "below" : "above"}
    </span>
  );
}

export function SdLevels({
  title,
  unit,
  rows,
  kv,
  ariaLabel,
  dp,
}: {
  title: string;
  unit: string;
  rows: { label: string; ratio: number; price: number; vs: number; avg?: boolean }[];
  kv: [string, ReactNode][];
  ariaLabel: string;
  dp: number;
}) {
  return (
    <section className="pl-panel vm" aria-label={ariaLabel} style={{ marginTop: 16 }}>
      <Band title={title} unit={unit} />
      <div className="vm-grid">
        <table className="vm-t">
          <thead>
            <tr>
              <th scope="col">Level</th>
              <th scope="col">Ratio</th>
              <th scope="col">Price</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className={r.avg ? "vm-avg" : undefined}>
                <th scope="row">
                  <b>{r.label}</b>
                </th>
                <td className="vm-c">
                  <span className="vm-p">{r.ratio.toFixed(dp)}</span>
                </td>
                <td className="vm-c">
                  <span className="vm-p">{Math.round(r.price).toLocaleString("en-IN")}</span>
                  <Chg v={r.vs} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Kv rows={kv} />
      </div>
    </section>
  );
}

export const SD_STEPS: { k: number; label: string }[] = [
  { k: 2, label: "+2 SD" },
  { k: 1, label: "+1 SD" },
  { k: 0, label: "Mean" },
  { k: -1, label: "−1 SD" },
  { k: -2, label: "−2 SD" },
];
