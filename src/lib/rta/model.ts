// Shared helpers for the live view (browser) and the EOD job (server).

/** Hold TTM EPS, sales and share count at the last fully-sourced row; re-price at the new close. */
export function scaleMultiples(base: { c: number; mcap: number; pe: number | null; ps: number | null }, close: number) {
  const k = close / base.c;
  return { mcap: base.mcap * k, pe: base.pe == null ? null : base.pe * k, ps: base.ps == null ? null : base.ps * k };
}

/** IST wall-clock helpers (Vercel runs in UTC). */
export function istNow(now = new Date()) {
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  const d = ist.toISOString().slice(0, 10);
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const dow = ist.getUTCDay();
  return { d, mins, dow, weekday: dow >= 1 && dow <= 5 };
}

/** NSE cash market 09:15–15:30 IST, Mon–Fri (exchange holidays not modelled). */
export function marketOpen(now = new Date()) {
  const t = istNow(now);
  return t.weekday && t.mins >= 9 * 60 + 15 && t.mins <= 15 * 60 + 30;
}
