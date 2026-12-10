/* eslint-disable react-hooks/set-state-in-effect -- port: verbatim from rta-live-aum-tracker (no lint config there; these rules postdate it); left unchanged so it behaves exactly as the old site. */
"use client";
// Debt build-up assumption, set from the dashboard for everyone. Applying it saves the rate
// and rebuilds the modelled AUM on the server, then reloads the page data.
// AMC Live Tracker port: `onSaved` re-reads /api/rta/data in place of router.refresh().
import { useEffect, useState } from "react";

export default function DebtRate({ rate, onSaved }: { rate: number; onSaved?: () => void }) {
  const [value, setValue] = useState((rate * 100).toFixed(2));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setValue((rate * 100).toFixed(2)), [rate]);

  const pct = Number(value);
  const changed = Number.isFinite(pct) && value.trim() !== "" && Math.abs(pct / 100 - rate) > 1e-6;

  async function apply() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/rta/debt-rate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rate: pct / 100 }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not update the rate");
      setMsg({ ok: true, text: `Saved for everyone · Total rebuilt at ${(j.rate * 100).toFixed(2)}%` });
      onSaved?.();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Could not update the rate" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <span
      className="aa-debt"
      title="Debt build-up: debt AUM (incl. liquid and overnight funds) grows at this annual rate by calendar day between month-ends; each month's gap to actual debt AUM is phased in as net flows. Changes Total for everyone."
    >
      <label className="aa-debt-label" htmlFor="aa-debt-rate">
        Debt growth
      </label>
      <input
        id="aa-debt-rate"
        className="aa-debt-input"
        inputMode="decimal"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && changed && !busy && apply()}
        aria-label="Debt annual growth rate (%)"
      />
      <span className="aa-debt-unit">% p.a.</span>
      <button type="button" className="aa-btn" disabled={!changed || busy || pct < -20 || pct > 30} onClick={apply}>
        {busy ? "Rebuilding..." : "Apply"}
      </button>
      {msg && <span className={`aa-debt-msg${msg.ok ? "" : " is-err"}`}>{msg.text}</span>}
    </span>
  );
}
