"use client";
// Small building blocks that reproduce the AMC Analytics markup 1:1
// (class names come from app/styles/analytics.css and shell.css).
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { CorrMode, Fit, FitSettings } from "@/lib/rta/fit";
import { CORR_MODES } from "@/lib/rta/fit";
import { strength } from "@/lib/rta/fit";
import { fmtLong, parseD, pct, RANGE_LABEL, RANGES, type Range } from "@/lib/rta/stats";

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

/** Optional custom start date next to the range presets (as on the AMC dashboard's "From 1 Dec 2023 ▾"). */
export interface FromPick {
  value: string | null; // YYYY-MM-DD; set = overrides the preset
  set: (d: string | null) => void;
  max: string; // last data date
  min?: string;
}
const yrsBetween = (a: string, b: string) => ((parseD(b).getTime() - parseD(a).getTime()) / (365.25 * 864e5)).toFixed(1);

function FromButton({ from, className, label }: { from: FromPick; className?: string; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const on = from.value != null;
  return (
    <span className="rta-from">
      <button
        type="button"
        aria-pressed={on}
        className={className}
        title="Start the period on a date you pick"
        onClick={() => {
          const el = ref.current;
          if (!el) return;
          try {
            el.showPicker();
          } catch {
            el.focus();
          }
        }}
      >
        {on ? `From ${fmtLong(from.value!)} · ${yrsBetween(from.value!, from.max)}Y` : "From date"}{" "}▾
      </button>
      <input
        ref={ref}
        type="date"
        className="rta-from-in"
        aria-label={`${label} start date`}
        min={from.min ?? "2015-01-01"}
        max={from.max}
        value={from.value ?? ""}
        onChange={(e) => e.target.value && from.set(e.target.value)}
      />
    </span>
  );
}

export function RangeButtons({ value, onChange, label = "Date range", from }: { value: Range; onChange: (r: Range) => void; label?: string; from?: FromPick }) {
  const custom = from?.value != null;
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label={label}>
      {RANGES.map((r) => (
        <button
          key={r}
          type="button"
          aria-pressed={!custom && value === r}
          className={!custom && value === r ? btnOn : btnOff}
          onClick={() => {
            from?.set(null);
            onChange(r);
          }}
        >
          {RANGE_LABEL[r]}
        </button>
      ))}
      {from && <FromButton from={from} label={label} className={custom ? btnOn : btnOff} />}
    </div>
  );
}

/** "i" button with a small pop-up of label / value rows (AMC dashboard style). */
export function Info({ label, title, rows }: { label: string; title?: string; rows: [string, ReactNode][] | ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", off);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <span className="rta-info" ref={box}>
      <button type="button" className="rta-info-btn" aria-label={`About ${label}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        i
      </button>
      {open && (
        <span className="rta-info-pop" id={id} role="tooltip">
          <span className="rta-info-h">{title ?? label}</span>
          {Array.isArray(rows) ? (
            (rows as [string, ReactNode][]).map(([k, v]) => (
              <span key={k} className="rta-info-row">
                <span className="rta-info-k">{k}</span>
                <span className="rta-info-v">{v}</span>
              </span>
            ))
          ) : (
            <span className="rta-info-v">{rows}</span>
          )}
        </span>
      )}
    </span>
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

export function Seg({ value, onChange, label, from }: { value: Range; onChange: (r: Range) => void; label: string; from?: FromPick }) {
  const custom = from?.value != null;
  return (
    <div className="vm-seg" role="group" aria-label={label}>
      {RANGES.map((r) => (
        <button
          key={r}
          type="button"
          aria-pressed={!custom && value === r}
          onClick={() => {
            from?.set(null);
            onChange(r);
          }}
        >
          {RANGE_LABEL[r]}
        </button>
      ))}
      {from && <FromButton from={from} label={label} />}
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
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground" title="AUM the price is fitted against. Total / Equity = industry AUM (also drives the AUM and Quarter Predictors). AMC-wise = this RTA's own equity AUM, the sum of the AMCs it services (Ratio, Regression, Valuation's Ratio / Best fit and Industry SIP's Ratio only).">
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
