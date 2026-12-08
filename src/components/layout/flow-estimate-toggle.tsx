"use client";

import { useFlowEstimateDisplay } from "./flow-estimate-context";

export function FlowEstimateToggle() {
  const { includeFlowEstimate, setIncludeFlowEstimate } = useFlowEstimateDisplay();

  return (
    <button
      type="button"
      onClick={() => setIncludeFlowEstimate(!includeFlowEstimate)}
      aria-pressed={includeFlowEstimate}
      title="Adds the missing month's net flow to Live AUM for the days after a full month has closed without a new holdings file (e.g. from 1 Dec while October is the latest). For the 8 listed AMCs this is SCORE's equity net flow for that month (to its latest snapshot until month-end lands); for the rest, the last reported month's estimated flow. Averages move by the share of their days in that gap. Never changes Holdings or per-stock values, and drops away once the new file lands."
      className={
        includeFlowEstimate
          ? "rounded-md bg-foreground px-2 py-1 text-xs text-background"
          : "rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
      }
    >
      Incl. Est. Flow: {includeFlowEstimate ? "On" : "Off"}
    </button>
  );
}
