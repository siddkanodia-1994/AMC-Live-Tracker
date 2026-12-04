"use client";
import { useState } from "react";
import type { Fit, FitSettings } from "@/lib/rta/fit";
import { fmtLong, inr, signed } from "@/lib/rta/stats";
import { RatioChart } from "../charts";
import { FitTiles, GapWord, SD_STEPS, SdLevels } from "../ui";

export default function Ratio({ fit, s, ticker, basisUnit, priceNote = "close" }: { fit: Fit; s: FitSettings; ticker: string; basisUnit: string; priceNote?: string }) {
  const [view, setView] = useState<"ratio" | "abs">("ratio");
  const [showPrice, setShowPrice] = useState(false);
  const gap = fit.priceNow / fit.ratioFair - 1;
  const ma = `AUM MA${s.ma}`;
  const zCls = fit.ratioZ < 0 ? "text-emerald-600" : "text-red-600";
  const btnOn = "rounded-md bg-foreground px-2 py-1 text-xs text-background";
  const btnOff = "rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground";

  return (
    <>
      <div className="aa-reused">
        <div className="grid grid-cols-1 gap-4 rounded-lg border bg-card p-4 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-2">
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Price vs Ratio Fair Value (mean)</p>
            <div className="flex flex-wrap items-baseline gap-3">
              <span className="font-mono text-2xl font-semibold tabular-nums">₹{inr(fit.priceNow, 2)}</span>
              <span className="text-xs text-muted-foreground">vs mean-ratio value</span>
              <span className="font-mono text-2xl font-semibold tabular-nums text-blue-600">₹{inr(fit.ratioFair, 2)}</span>
            </div>
            <p className="text-sm text-muted-foreground">
              Price is <GapWord gap={gap} /> the mean-ratio value. Today&apos;s ratio {fit.ratioNow.toFixed(6)} is {signed(fit.ratioZ)} SD from its{" "}
              {s.range} mean (−1 SD {(fit.ratioMean - fit.ratioSd).toFixed(6)} · +1 SD {(fit.ratioMean + fit.ratioSd).toFixed(6)}).
            </p>
            <div className="overflow-x-auto rounded-md border bg-background px-3 py-2 font-mono text-xs whitespace-nowrap">
              Price = {fit.ratioMean.toFixed(6)} × {ma} = {fit.ratioMean.toFixed(6)} × ₹{inr(fit.aumMaNow)} Cr = ₹{inr(fit.ratioFair, 2)}
            </div>
            <div className="font-mono text-[11px] leading-relaxed text-muted-foreground">
              n {fit.n} sessions · mean of Price ÷ {ma} from {fmtLong(fit.start)} · {ticker}.NS {priceNote} {fmtLong(fit.end)} · industry {basisUnit}
            </div>
          </div>
          <FitTiles fit={fit} mode={s.corr} />
        </div>
      </div>

      <div className="aa-reused" style={{ marginTop: 16 }}>
        <div className="space-y-2 rounded-lg border bg-card p-4">
          <p className="text-sm font-medium text-foreground">Industry AUM vs. Share Price</p>
          <p className="text-xs text-muted-foreground">
            Range, Moving avg, AUM-only avg and Correlation come from the toolbar above and re-fit the Regression section too. The fair-value line and ratio bands always use levels; the Correlation setting only changes the r and R² tiles. Save as default stores them
            for Ratio and Regression only; the Valuation Model keeps its own settings.
          </p>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                <span className="font-mono">
                  Mean ratio {fit.ratioMean.toFixed(6)} · Current {fit.ratioNow.toFixed(6)} · <span className={zCls}>Z-score {fit.ratioZ.toFixed(2)}σ</span> ·{" "}
                  {fit.n} trading days, {s.ma}D avg AUM ({s.aumOnly ? "raw price" : `${s.ma}D avg price`})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1" role="group" aria-label="Chart view">
                  <button type="button" className={view === "abs" ? btnOn : btnOff} onClick={() => setView("abs")}>
                    Absolute
                  </button>
                  <button type="button" className={view === "ratio" ? btnOn : btnOff} onClick={() => setView("ratio")}>
                    Ratio
                  </button>
                </div>
                {view === "ratio" && (
                  <button type="button" className={btnOff} onClick={() => setShowPrice((v) => !v)}>
                    {showPrice ? "− Hide" : "+ Show"} {ticker}{" "}share price
                  </button>
                )}
              </div>
            </div>
            <div className="h-80 w-full">
              <RatioChart rows={fit.rows} m={fit.ratioMean} s={fit.ratioSd} view={view} showPrice={showPrice} ticker={ticker} />
            </div>
          </div>
        </div>
      </div>

      <SdLevels
        title="Ratio Analysis"
        unit={`Price ÷ ${ma} · ₹ per share · vs ${priceNote === "live" ? "live price" : "last close"} ₹${inr(fit.priceNow, 2)}`}
        ariaLabel="Ratio analysis"
        dp={6}
        rows={SD_STEPS.map(({ k, label }) => {
          const ratio = fit.ratioMean + k * fit.ratioSd;
          const price = ratio * fit.aumMaNow;
          return { label, ratio, price, vs: price / fit.priceNow - 1, avg: k === 0 };
        })}
        kv={[
          ["Current ratio", fit.ratioNow.toFixed(6)],
          ["Z-score", fit.ratioZ.toFixed(2)],
          [`Today's ${ma}`, `₹${inr(fit.aumMaNow)} Cr`],
          ["Sessions", `${fit.n} · ${fit.start} → ${fit.end}`],
        ]}
      />
    </>
  );
}
