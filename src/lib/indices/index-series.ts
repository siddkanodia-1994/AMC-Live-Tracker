import type { LedgerPoint } from "@/lib/aum/period-ledger";
import { LEDGER_SPECIAL_SESSIONS } from "@/lib/aum/period-ledger-rows";
import {
  INDEX_HISTORY_FROM,
  SUMMARY_INDEX_KEYS,
  type IndexCloseRow,
  type IndexHistoryPayload,
  type IndexLivePayload,
  type SummaryIndexKey,
} from "./summary-indices";

/** "2026-12-11T07:54:16Z" → "2026-12-11" (the IST calendar day). */
export function istDateOf(iso: string): string | null {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return new Date(t + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Nifty Macro's data/historical.json rows → per-index closes from
 * INDEX_HISTORY_FROM on, oldest first, one per date.
 */
export function parseNiftyMacroHistory(rows: unknown): IndexHistoryPayload {
  const series = Object.fromEntries(SUMMARY_INDEX_KEYS.map((k) => [k, [] as IndexCloseRow[]])) as Record<SummaryIndexKey, IndexCloseRow[]>;
  let lastDate: string | null = null;
  if (!Array.isArray(rows)) return { lastDate, series };
  const sorted = rows
    .filter((r): r is Record<string, unknown> & { date: string } => typeof r?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const row of sorted) {
    if (row.date < INDEX_HISTORY_FROM) continue;
    for (const key of SUMMARY_INDEX_KEYS) {
      const close = (row[key] as { close?: unknown } | undefined)?.close;
      if (typeof close !== "number" || !Number.isFinite(close) || close <= 0) continue;
      const list = series[key];
      if (list.length && list[list.length - 1][0] === row.date) list[list.length - 1] = [row.date, close];
      else list.push([row.date, close]);
    }
    if (lastDate === null || row.date > lastDate) lastDate = row.date;
  }
  return { lastDate, series };
}

/** Nifty Macro's /api/live-prices body → today's levels (none when it says stale). */
export function parseNiftyMacroLive(body: unknown): IndexLivePayload {
  const b = (body ?? {}) as Record<string, unknown>;
  const marketOpen = b.marketOpen === true;
  const asOf = typeof b.asOf === "string" ? b.asOf : null;
  const levels: Partial<Record<SummaryIndexKey, number>> = {};
  if (b.stale !== true) {
    for (const key of SUMMARY_INDEX_KEYS) {
      const v = b[key];
      if (typeof v === "number" && Number.isFinite(v) && v > 0) levels[key] = v;
    }
  }
  return { marketOpen, asOf, levels };
}

/**
 * One index's ledger points: its stored daily closes, plus today's live level
 * as the latest day when it is for a later date than the last stored close
 * (like live AUM's overlay). Once Nifty Macro's EOD update stores today's
 * close, that close wins. Muhurat / DR-test sessions are left out, as in AUM
 * Summary.
 */
export function indexLedgerPoints(
  closes: IndexCloseRow[] | undefined,
  live: { value: number | undefined; asOf: string | null } | null
): { points: LedgerPoint[]; liveDate: string | null } {
  const points: LedgerPoint[] = [];
  for (const [date, close] of closes ?? []) {
    if (LEDGER_SPECIAL_SESSIONS.has(date)) continue;
    points.push({ date, value: close });
  }
  const liveDay = live?.asOf ? istDateOf(live.asOf) : null;
  const last = points.at(-1)?.date ?? null;
  if (live && live.value !== undefined && Number.isFinite(live.value) && liveDay && (last === null || liveDay > last)) {
    points.push({ date: liveDay, value: live.value });
    return { points, liveDate: liveDay };
  }
  return { points, liveDate: null };
}

/** Latest value and its change on the day before, as a fraction. */
export function latestWithChange(points: LedgerPoint[]): { date: string; value: number; change: number | null } | null {
  const last = points.at(-1);
  if (!last) return null;
  const prev = points.at(-2);
  return { date: last.date, value: last.value, change: prev && prev.value ? last.value / prev.value - 1 : null };
}

/**
 * Financial-year-to-date return, point to point: the latest level against the
 * last close of the previous financial year (on or before 31 Mar). Null
 * without a close before the current FY began.
 */
export function fytdReturn(points: LedgerPoint[]): { base: number; baseDate: string; value: number; date: string; change: number } | null {
  const last = points.at(-1);
  if (!last) return null;
  const y = Number(last.date.slice(0, 4));
  const m = Number(last.date.slice(5, 7));
  const fyStart = `${m >= 4 ? y : y - 1}-04-01`;
  let base: LedgerPoint | undefined;
  for (let i = points.length - 1; i >= 0; i--) {
    if (points[i].date < fyStart) {
      base = points[i];
      break;
    }
  }
  if (!base || !base.value) return null;
  return { base: base.value, baseDate: base.date, value: last.value, date: last.date, change: last.value / base.value - 1 };
}
