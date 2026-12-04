import "server-only";

// Yahoo Finance chart API (no key). NSE symbols use the .NS suffix; NIFTY 50 is ^NSEI.
const BASE = "https://query1.finance.yahoo.com/v8/finance/chart/";
export const NIFTY_SYMBOL = "^NSEI";
export const NIFTY500_SYMBOL = "^CRSLDX";

export interface Quote {
  last: number;
  open: number | null;
  high: number | null;
  low: number | null;
  prevClose: number | null;
  time: string | null; // ISO time of the last trade
}

export interface Candle {
  d: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface ChartResult {
  meta: {
    symbol: string;
    regularMarketPrice?: number;
    regularMarketTime?: number;
    regularMarketDayHigh?: number;
    regularMarketDayLow?: number;
    gmtoffset?: number;
  };
  timestamp?: number[];
  indicators: { quote: { open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[]; volume: (number | null)[] }[] };
}

async function chart(symbol: string, params: Record<string, string>): Promise<ChartResult> {
  const url = `${BASE}${encodeURIComponent(symbol)}?${new URLSearchParams({ interval: "1d", includePrePost: "false", ...params })}`;
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (rta-live-aum-tracker)", Accept: "application/json" }, cache: "no-store" });
  if (!res.ok) throw new Error(`Yahoo Finance returned ${res.status} for ${symbol}`);
  const j = (await res.json()) as { chart: { result: ChartResult[] | null; error: { description?: string } | null } };
  const r = j.chart.result?.[0];
  if (!r) throw new Error(`Yahoo Finance: ${j.chart.error?.description ?? "no data"} for ${symbol}`);
  return r;
}

function candles(r: ChartResult): Candle[] {
  const off = r.meta.gmtoffset ?? 19800;
  const q = r.indicators.quote[0];
  const out: Candle[] = [];
  (r.timestamp ?? []).forEach((ts, i) => {
    const c = q.close[i];
    if (c == null) return; // Yahoo sometimes leaves a session blank
    out.push({
      d: new Date((ts + off) * 1000).toISOString().slice(0, 10),
      open: q.open[i] ?? c,
      high: q.high[i] ?? c,
      low: q.low[i] ?? c,
      close: c,
      volume: q.volume[i] ?? 0,
    });
  });
  return out;
}

/** Latest quote. Previous close = last completed session's close (Yahoo's own field is unreliable). */
export async function quote(symbol: string): Promise<Quote> {
  const r = await chart(symbol, { range: "5d" });
  const off = r.meta.gmtoffset ?? 19800;
  const last = r.meta.regularMarketPrice;
  if (last == null) throw new Error(`Yahoo Finance: no price for ${symbol}`);
  const tradeDay = r.meta.regularMarketTime ? new Date((r.meta.regularMarketTime + off) * 1000).toISOString().slice(0, 10) : null;
  const cs = candles(r);
  const today = cs.find((c) => c.d === tradeDay);
  const prev = cs.filter((c) => !tradeDay || c.d < tradeDay).pop();
  return {
    last,
    open: today?.open ?? null,
    high: r.meta.regularMarketDayHigh ?? today?.high ?? null,
    low: r.meta.regularMarketDayLow ?? today?.low ?? null,
    prevClose: prev?.close ?? null,
    time: r.meta.regularMarketTime ? new Date(r.meta.regularMarketTime * 1000).toISOString() : null,
  };
}

export async function quotes(symbols: string[]): Promise<Record<string, Quote>> {
  const res = await Promise.all(symbols.map(async (s) => [s, await quote(s)] as const));
  return Object.fromEntries(res);
}

/** Daily candles between two IST dates (inclusive). */
export async function dailyCandles(symbol: string, from: string, to: string): Promise<Candle[]> {
  const p1 = Math.floor(Date.parse(from + "T00:00:00+05:30") / 1000);
  const p2 = Math.floor(Date.parse(to + "T23:59:59+05:30") / 1000);
  const r = await chart(symbol, { period1: String(p1), period2: String(p2) });
  return candles(r).filter((c) => c.d >= from && c.d <= to);
}
