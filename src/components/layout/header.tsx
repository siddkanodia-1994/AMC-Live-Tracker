import Link from "next/link";
import { DownloadExcelButton } from "./download-excel-button";
import { FlowEstimateToggle } from "./flow-estimate-toggle";
import { GoldSilverBlendToggle } from "./gold-silver-blend-toggle";
import { HeaderStatsSlot } from "./header-stats-slot";
import { HeaderStatsToggle } from "./header-stats-toggle";
import { LiveClockBadge } from "./live-clock-badge";
import { ThemeToggle } from "./theme-toggle";

export function Header() {
  return (
    <header id="site-header" className="sticky top-0 z-50 border-b bg-card">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2.5 sm:px-6">
        <Link href="/" className="shrink-0 font-semibold tracking-tight">
          AMC Live AUM Tracker
        </Link>
        <HeaderStatsSlot />
        <nav className="flex shrink-0 items-center gap-2">
          <DownloadExcelButton />
          <Link
            href="/admin"
            className="text-sm text-muted-foreground hover:text-foreground px-2 py-1"
          >
            Admin
          </Link>
          <FlowEstimateToggle />
          <GoldSilverBlendToggle />
          <LiveClockBadge />
          <ThemeToggle />
          <HeaderStatsToggle />
        </nav>
      </div>
    </header>
  );
}
