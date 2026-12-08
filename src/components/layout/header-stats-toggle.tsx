"use client";

import { useEffect, useState } from "react";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

// Folds the header's stats row away so the sticky header takes one line
// instead of two, giving the charts below more room. Remembered in this
// browser; shown by default. The row is hidden with a data attribute on
// <html> (see globals.css) so the server-rendered header needs no state.
const STORAGE_KEY = "header-stats-collapsed";
const ATTR = "data-header-stats-collapsed";

export function HeaderStatsToggle() {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- mount-time localStorage read, kept out of the initializer so SSR/first paint match
      if (localStorage.getItem(STORAGE_KEY) === "true") setCollapsed(true);
    } catch {
      // localStorage unavailable: keep the stats shown.
    }
  }, []);

  useEffect(() => {
    document.documentElement.toggleAttribute(ATTR, collapsed);
  }, [collapsed]);

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      // Not persisted; the toggle still works for this visit.
    }
  };

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-pressed={collapsed}
      aria-label={collapsed ? "Show the header stats" : "Hide the header stats"}
      title={collapsed ? "Show the header stats" : "Hide the header stats to give the charts more room"}
      onClick={toggle}
    >
      {collapsed ? <ChevronDownIcon className="size-4" /> : <ChevronUpIcon className="size-4" />}
    </Button>
  );
}
