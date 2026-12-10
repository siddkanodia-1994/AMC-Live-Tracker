// Merge a live Yahoo Finance quote into the stored dataset so every section recomputes on it.
// Industry AUM for the live day extends the latest modelled row: excl. debt moves with NIFTY 500,
// debt (incl. liquid & overnight) accrues at the debt growth rate (the provisional path, no gap phasing).
import { extendLive } from "./aumModel";
import type { Dataset } from "./data";
import { scaleMultiples } from "./model";
import type { LiveState } from "./useLive";

const isWeekday = (d: string) => {
  const w = new Date(d + "T00:00:00Z").getUTCDay();
  return w >= 1 && w <= 5;
};

export function withLive(ds: Dataset, live: LiveState): { ds: Dataset; isLive: boolean } {
  if (live.status !== "ok") return { ds, isLive: false };
  const q = live.quotes[ds.company.key];
  if (!q || !q.last) return { ds, isLive: false };
  const last = ds.prices[ds.prices.length - 1];
  // In market hours, use the live price. After the close (before the EOD job stores it),
  // still show today's last price on a weekday that is newer than the stored data.
  const usable = live.marketOpen || (isWeekday(live.d) && live.d > last.d);
  if (!usable || live.d < last.d) return { ds, isLive: false };

  const base = live.d === last.d ? ds.prices[ds.prices.length - 2] : last;
  const nifty = live.nifty?.last ?? base.nifty;
  const row = { d: live.d, c: q.last, nifty, ...scaleMultiples(base, q.last) };
  const prices = live.d === last.d ? [...ds.prices.slice(0, -1), row] : [...ds.prices, row];

  let aum = ds.aum;
  const lastAum = aum[aum.length - 1];
  const n500 = live.nifty500?.last;
  if (n500 && !(lastAum.d === live.d && lastAum.rep)) {
    const from = lastAum.d === live.d ? aum[aum.length - 2] : lastAum;
    const e = extendLive({ d: from.d, ex_debt: from.exd, equity: from.eq, ehs: from.ehs, debt: from.debt, nifty500: from.n500 }, live.d, n500, ds.debtRate);
    const a = { d: live.d, exd: e.ex_debt, ehs: e.ehs, eq: e.equity, debt: e.debt, tot: e.total, n500, rep: false, prov: true };
    aum = lastAum.d === live.d ? [...aum.slice(0, -1), a] : [...aum, a];
  }
  return { ds: { ...ds, asOf: live.d, prices, aum }, isLive: live.marketOpen };
}
