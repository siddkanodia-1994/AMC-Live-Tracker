// The Target Price table's words (AMC Analytics → Valuation Model): the short
// key figure beside each method's name and the lines its ⓘ shows. Pure text
// from the computed table and settings, apart from the component so it can be
// tested. (2026-12-01: these replaced the one-paragraph note under each name.)

import { rangeLabel } from "../aum/date-range";
import { formatLedgerInr } from "../aum/period-ledger";
import { SCENARIO_KEYS, type Scenario, type ScenarioKey, type TargetPriceTable, type ValuationMethodKey } from "./target-price";
import type { ValuationSettings } from "./target-price-inputs";
import { fyLabel } from "./target-year";
import { CUSTOM_AUM_DAYS, sdLevelText, sdLevelsText, type ValuationSdLevels } from "./valuation-settings";

/** One ⓘ line: a label and its text. */
export type MethodDetail = [label: string, text: string];

export const METHOD_NAMES: Record<ValuationMethodKey, string> = {
  ratio: "Ratio",
  bestFit: "Best fit line",
  pe: "PE",
  mcapSales: "Mcap / Sales",
};

/** "10D-avg", "live" (0) or "custom". */
export function dayText(days: number): string {
  return days === CUSTOM_AUM_DAYS ? "custom" : days === 0 ? "live" : `${days}D-avg`;
}

function cap(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function fitText(line: TargetPriceTable["bestFitLine"]): string | null {
  return line ? `R² ${line.r2.toFixed(2)} · ${line.sessions} sessions` : null;
}

/** "override 35.0 / 40.0 / 45.0x", "chart band −1 SD / Mean / +1 SD over 3Y: 36.9 / 40.6 / 44.3x", or a mix. */
export function multipleSourceText(
  multiples: Scenario,
  fromBand: Record<ScenarioKey, boolean>,
  levels: ValuationSdLevels,
  bandText: string,
  typedWord: string
): string {
  const keys = SCENARIO_KEYS.filter((k) => multiples[k] !== null);
  if (keys.length === 0) return "no band data";
  const values = `${keys.map((k) => multiples[k]!.toFixed(1)).join(" / ")}x`;
  if (keys.every((k) => !fromBand[k])) return `${typedWord} ${values}`;
  if (keys.every((k) => fromBand[k])) return `chart band ${sdLevelsText(levels)} over ${bandText}: ${values}`;
  return `${typedWord} where entered, else the chart band over ${bandText}: ${values}`;
}

/** The key figure: "35.0 / 38.7 / 42.4x", "override 35.0 / 40.0 / 45.0x" or "… · part override". */
function multipleTag(multiples: Scenario, fromBand: Record<ScenarioKey, boolean>, typedWord: string): string {
  const keys = SCENARIO_KEYS.filter((k) => multiples[k] !== null);
  if (keys.length === 0) return "no band data";
  const values = `${keys.map((k) => multiples[k]!.toFixed(1)).join(" / ")}x`;
  if (keys.every((k) => fromBand[k])) return values;
  if (keys.every((k) => !fromBand[k])) return `${typedWord} ${values}`;
  return `${values} · part ${typedWord}`;
}

/** The short key figure beside a method's name. */
export function methodTag(key: ValuationMethodKey, t: TargetPriceTable, s: ValuationSettings): string {
  switch (key) {
    case "ratio":
      return `${rangeLabel(s.ratioRange)}${t.ratioFit ? ` · ${t.ratioFit.sessions} sessions` : ""}`;
    case "bestFit": {
      const r2 = t.bestFitLine ? `R² ${t.bestFitLine.r2.toFixed(2)} · ` : "";
      if (t.bestFitBasis === "modelSd") return `${r2}Model SD`;
      const sd = t.bestFitSd?.sd;
      return `${r2}SD ${sd != null ? `${(sd * 100).toFixed(2)}%` : "n/a"}${t.bestFitSd?.typed ? " typed" : ""}`;
    }
    case "pe":
      return multipleTag(t.peMultiples, t.peFromBand, "override");
    case "mcapSales":
      return multipleTag(t.mcapSalesMultiples, t.mcapSalesFromBand, "typed");
  }
}

/** What a method's ⓘ shows, line by line (the same facts the note under its name used to give). */
export function methodDetails(key: ValuationMethodKey, t: TargetPriceTable, s: ValuationSettings, fy: number, bandText: string): MethodDetail[] {
  const lines: (MethodDetail | null)[] = [];
  switch (key) {
    case "ratio":
      lines.push(
        ["Ratio", `Share price ÷ ${dayText(s.ratioHistoryDays)} equity AUM`],
        ["Period", `${rangeLabel(s.ratioRange)}${t.ratioFit ? ` · ${t.ratioFit.sessions} sessions` : ""}`],
        ["Bear / Base / Bull", `The mean ratio at ${sdLevelsText(t.sdLevels)}`],
        ["Multiplied by", `Today's ${dayText(s.ratioTodayDays)} AUM, ₹${formatLedgerInr(t.ratioAumCr)} Cr`]
      );
      break;
    case "bestFit": {
      const fit = fitText(t.bestFitLine);
      if (t.bestFitBasis === "modelSd" && t.bestFitModel) {
        lines.push(
          ["Line", `Share price vs ${dayText(t.bestFitModel.maDays)} AUM, fitted on ${rangeLabel(t.bestFitModel.range)}`],
          fit ? ["Fit", fit] : null,
          ["Bear / Base / Bull", `Share price ÷ Model at ${sdLevelsText(t.sdLevels)} (Model SD)`],
          ["Multiplied by", `Today's model value, ₹${formatLedgerInr(t.bestFitModel.modelValue)}`]
        );
      } else {
        const bfs = t.bestFitSd;
        const sdPct = bfs?.sd != null ? `${(bfs.sd * 100).toFixed(2)}%` : null;
        lines.push(
          ["Line", `Share price vs ${dayText(s.bestFitMaDays)} AUM, fitted on ${rangeLabel(s.bestFitRange)}`],
          fit ? ["Fit", fit] : null,
          [
            "Regression target",
            `The line at today's ${dayText(s.bestFitAumDays)} AUM (₹${formatLedgerInr(t.bestFitAumCr)} Cr): ₹${bfs?.target != null ? formatLedgerInr(bfs.target) : "—"}`,
          ],
          [
            "SD %",
            sdPct === null
              ? "Not enough history for an SD"
              : bfs?.typed
                ? `${sdPct}, typed (auto ${bfs.autoSd != null ? `${(bfs.autoSd * 100).toFixed(2)}%` : "n/a"})`
                : `${sdPct}, 1 SD of Share price ÷ Best fit`,
          ],
          ["Bear / Base / Bull", `Base = Target × (1 + Base level × SD %), at ${sdLevelText(t.sdLevels.base)}; Bear / Bull = Base × (1 ∓ ${t.sdLevels.spread} × SD %)`]
        );
      }
      break;
    }
    case "pe":
      lines.push(
        ["Formula", `${fyLabel(fy)}E PAT × target PE ÷ shares`],
        ["Target PE", cap(multipleSourceText(t.peMultiples, t.peFromBand, t.sdLevels, bandText, "override"))],
        ["Discounted", `2 periods, at the ${fyLabel(fy - 1)} and ${fyLabel(fy - 2)} rates`]
      );
      break;
    case "mcapSales":
      lines.push(
        ["Formula", `${fyLabel(fy)}E revenue × Mcap / Sales ÷ shares`],
        ["Multiple", cap(multipleSourceText(t.mcapSalesMultiples, t.mcapSalesFromBand, t.sdLevels, bandText, "typed"))],
        ["Discounted", "2 periods"]
      );
      break;
  }
  return lines.filter((l): l is MethodDetail => l !== null);
}

/** What the Average was built from, after rescaling, e.g. "Ratio 66.7% · Best fit line 33.3%". */
export function weightMixText(t: TargetPriceTable): string {
  const parts = (Object.keys(METHOD_NAMES) as ValuationMethodKey[]).flatMap((k) => {
    const share = t.averageShares[k];
    return share === null ? [] : [`${METHOD_NAMES[k]} ${(Math.round(share * 1000) / 10).toString()}%`];
  });
  return parts.length ? parts.join(" · ") : "No method has a value and a weight";
}

/** True when a weighted method has no value, so the others were scaled up to fill its share. */
export function weightsRescaled(t: TargetPriceTable, weights: ValuationSettings["weights"]): boolean {
  return (Object.keys(METHOD_NAMES) as ValuationMethodKey[]).some((k) => weights[k] > 0 && t.averageShares[k] === null);
}
