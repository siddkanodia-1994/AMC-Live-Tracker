"use client";

// SCORE charts' own Dark / Light switch, independent of the dashboard's
// dark-mode toggle. Dark by default (as on the old site); the choice is kept
// per browser. Flipped by the icon in each chart card's corner.
import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

export type ScoreChartTheme = "dark" | "light";
const KEY = "amc-score-chart-theme";
// A plain array, not a Set: score-guards.test.ts flags any Set/Map delete call here as a write.
let listeners: (() => void)[] = [];

function read(): ScoreChartTheme {
  try {
    return window.localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

let current: ScoreChartTheme | null = null;

export function setScoreChartTheme(t: ScoreChartTheme) {
  current = t;
  try {
    window.localStorage.setItem(KEY, t);
  } catch {
    /* storage blocked: the choice lasts until reload */
  }
  listeners.forEach((l) => l());
}

export function useScoreChartTheme(): ScoreChartTheme {
  return useSyncExternalStore(
    (l) => {
      listeners = [...listeners, l];
      return () => {
        listeners = listeners.filter((x) => x !== l);
      };
    },
    () => (current ??= read()),
    () => "dark",
  );
}

/** One round icon that flips the theme (for a chart card's corner). */
export function ScoreChartThemeIcon() {
  const theme = useScoreChartTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button type="button" className="sc-theme-icon" onClick={() => setScoreChartTheme(next)} title={`Switch charts to ${next}`} aria-label={`Switch SCORE charts to ${next}`}>
      {theme === "dark" ? <Sun strokeWidth={1.8} aria-hidden /> : <Moon strokeWidth={1.8} aria-hidden />}
    </button>
  );
}
