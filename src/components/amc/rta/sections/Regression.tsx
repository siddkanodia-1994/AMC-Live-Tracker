"use client";
import type { Fit, FitSettings } from "@/lib/rta/fit";
import { fmtLong, inr, signed } from "@/lib/rta/stats";
import { ActualVsModel, ModelRatioChart, ScatterFit } from "../charts";
import { FitTiles, GapWord, SD_STEPS, SdLevels } from "../ui";

function Check({ ok, title, sub }: { ok: boolean; title: string; sub: string }) {
  const box = ok
    ? "rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs"
    : "rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs";
  return (
    <div className={box}>
      {ok ? (
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-circle-check mb-1 size-3.5 text-emerald-600" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      ) : (
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-triangle-alert mb-1 size-3.5 text-amber-600" aria-hidden="true">
          <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </svg>
      )}
      <div className="font-mono font-semibold text-foreground">{title}</div>
      <div className="mt-0.5 text-muted-foreground">{sub}</div>
    </div>
  );
}

export default function Regression({ fit, s, ticker, modelledN, priceNote = "close" }: { fit: Fit; s: FitSettings; ticker: string; modelledN: number; priceNote?: string }) {
  const gap = fit.priceNow / fit.modelNow - 1;
  const loses = fit.holdoutModelErr > fit.holdoutNaiveErr;
  const moved = fit.aumMax / fit.aumMin - 1;
  const ma = `AumMA${s.ma}`;

  return (
    <div className="aa-reused">
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3">
          <div className="grid grid-cols-1 gap-4 rounded-lg border bg-card p-4 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-2">
              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Price vs AUM Fair Value</p>
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="font-mono text-2xl font-semibold tabular-nums">₹{inr(fit.priceNow, 2)}</span>
                <span className="text-xs text-muted-foreground">vs fair value</span>
                <span className="font-mono text-2xl font-semibold tabular-nums text-blue-600">₹{inr(fit.modelNow, 2)}</span>
              </div>
              <p className="text-sm text-muted-foreground">
                Price is <GapWord gap={gap} /> the model. The model{" "}
                <span className={`font-semibold ${loses ? "text-red-600" : "text-emerald-600"}`}>
                  {loses ? "loses to" : "beats"}
                </span>{" "}
                “price unchanged” out of sample ({(fit.holdoutModelErr * 100).toFixed(1)}% vs {(fit.holdoutNaiveErr * 100).toFixed(1)}% error)
                {loses ? ": read the gap as context, not a signal." : "."}
              </p>
              <div className="overflow-x-auto rounded-md border bg-background px-3 py-2 font-mono text-xs">
                Price = {fit.b.toFixed(6)} × {ma}[t] {fit.a >= 0 ? "+" : "−"} {Math.abs(fit.a).toFixed(2)}
              </div>
              <div className="font-mono text-[11px] leading-relaxed text-muted-foreground">
                n {fit.n} sessions · fitted from {fmtLong(fit.start)} · AUM same-day · R² {fit.r2Levels.toFixed(2)}, r {fit.rLevels.toFixed(2)} (in-sample) · {ticker}.NS {priceNote}{" "}
                {fmtLong(fit.end)}
              </div>
              {modelledN > 0 && (
                <p className="text-[11px] text-amber-600">
                  {modelledN} of {fit.n}{" "}sessions use modelled daily AUM — only month-end values are actual.
                </p>
              )}
            </div>
            <FitTiles fit={fit} mode={s.corr} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          <Check ok={fit.n >= 60} title={`${fit.n} sessions`} sub="needs ≥ 60" />
          <Check
            ok={Math.abs(fit.nwT) >= 2}
            title={`NW t = ${fit.nwT.toFixed(2)}`}
            sub={`${Math.abs(fit.nwT) >= 2 ? "significant" : "not significant"} (needs ≥2), ${fit.lags} lags`}
          />
          <Check ok={moved >= 0.1} title={`AUM MA ₹${inr(fit.aumMin, 2)} cr–₹${inr(fit.aumMax, 2)} cr`} sub={`moved ${(moved * 100).toFixed(0)}% over the fit (needs ≥10%)`} />
          <Check
            ok={!loses}
            title={`Holdout ${(fit.holdoutModelErr * 100).toFixed(1)}% vs ${(fit.holdoutNaiveErr * 100).toFixed(1)}%`}
            sub={`${loses ? "loses to" : "beats"} "price unchanged" over the last ${fit.holdoutN} sessions`}
          />
          <Check
            ok={fit.dw >= 1.5}
            title={`Durbin–Watson ${fit.dw.toFixed(2)}`}
            sub={fit.dw >= 1.5 ? "errors look independent" : "errors autocorrelated: gaps persist for weeks"}
          />
        </div>

        <div className="space-y-1 rounded-lg border bg-card p-4">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Share Price: Actual vs Model</p>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-end gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-5 border-t-2" style={{ borderColor: "var(--color-foreground)" }} />
                Close
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block size-3 rounded-sm" style={{ backgroundColor: "#CDA97E" }} />
                Close above model
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block size-3 rounded-sm" style={{ backgroundColor: "#93A8DD" }} />
                Close below model
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-5 border-t-2 border-dashed" style={{ borderColor: "#3B63C9" }} />
                Model (fair value)
              </span>
            </div>
            <div className="h-[320px] w-full">
              <ActualVsModel rows={fit.rows} />
            </div>
          </div>
        </div>

        <div className="space-y-1 rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">
            <span className="font-semibold tracking-wide uppercase">Share Price ÷ Model</span>· each session&apos;s close over the levels best-fit line (AUM MA
            {s.ma}), with the mean and ±1 / ±2 SD of the fit window
          </p>
          <p className="text-xs text-muted-foreground">
            Above 1.00 the close was above the line, below 1.00 under it. Today {fit.mrNow.toFixed(4)} ({signed(fit.mrZ)}{" "}SD). The line is fitted on these
            same sessions, so the mean sits near 1.00; the SD lines show how far the price has typically strayed from it, not the odds of reaching a level.
          </p>
          <div className="h-[300px] w-full">
            <ModelRatioChart rows={fit.rows} m={fit.mrMean} s={fit.mrSd} />
          </div>
        </div>

        <SdLevels
          title="Model Ratio Analysis"
          unit={`Close ÷ Model · ₹ per share · today's model value ₹${inr(fit.modelNow, 2)} · vs ${priceNote === "live" ? "live price" : "last close"} ₹${inr(fit.priceNow, 2)}`}
          ariaLabel="Model ratio analysis"
          dp={4}
          rows={SD_STEPS.map(({ k, label }) => {
            const ratio = fit.mrMean + k * fit.mrSd;
            const price = ratio * fit.modelNow;
            return { label, ratio, price, vs: price / fit.priceNow - 1, avg: k === 0 };
          })}
          kv={[
            ["Today's ratio", fit.mrNow.toFixed(4)],
            ["Z-score", signed(fit.mrZ)],
            ["Today's model value", `₹${inr(fit.modelNow, 2)}`],
            ["Sessions", `${fit.n} · ${fit.start} → ${fit.end}`],
          ]}
        />

        <div className="space-y-1 rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">
            <span className="font-semibold tracking-wide uppercase">AUM MA{s.ma} → Price</span>{" "}· each session, shaded by date · AUM same-day
          </p>
          <div className="space-y-2">
            <div className="h-[340px] w-full">
              <ScatterFit rows={fit.rows} a={fit.a} b={fit.b} />
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="inline-block size-3 rounded-sm" style={{ backgroundColor: "rgb(203, 213, 240)" }} />
                Older
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block size-3 rounded-sm" style={{ backgroundColor: "rgb(30, 58, 138)" }} />
                Recent
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block size-3 rounded-full border-2" style={{ borderColor: "rgb(17, 24, 39)" }} />
                Latest ({fmtLong(fit.end)})
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-5 border-t-2 border-dashed" style={{ borderColor: "rgb(59, 99, 201)" }} />
                Fit
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
