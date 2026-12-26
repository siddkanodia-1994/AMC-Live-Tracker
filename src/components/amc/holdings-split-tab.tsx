"use client";

import { useState } from "react";
import type { TopNOption } from "@/lib/utils/top-n";
import { MarketCapSplitTable } from "./market-cap-split-table";
import { SectoralHoldingsTable } from "./sectoral-holdings-table";

const VIEWS = [
  { key: "sector", label: "Sector" },
  { key: "market-cap", label: "Market cap" },
] as const;

/** The Sectoral Holdings tab: each AMC's equity AUM split by sector or by market cap. */
export function HoldingsSplitTab({ topN }: { topN: TopNOption }) {
  const [view, setView] = useState<(typeof VIEWS)[number]["key"]>("sector");

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1 text-sm">
        <span className="text-muted-foreground">Split by:</span>
        {VIEWS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            onClick={() => setView(key)}
            className={`rounded-md px-2 py-1 ${
              view === key ? "bg-[var(--toolbar-accent)] text-white" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {view === "sector" ? <SectoralHoldingsTable topN={topN} /> : <MarketCapSplitTable topN={topN} />}
    </div>
  );
}
