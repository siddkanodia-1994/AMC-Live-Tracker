// Ported verbatim from tusk-amc-dashboard @ 8eb55f9 (src/lib/supabase-query.ts) -- AMC Score.
// Keep it identical to the source: the figures must match the old site.

// Supabase query builder returns PromiseLike (not Promise) — use any to accept both.
// Return types are still correctly typed via the fallback parameter.
/* eslint-disable @typescript-eslint/no-explicit-any */

export async function safeQuery<T = any>(
  query: any,
  fallback: T[] = [],
  context?: string
): Promise<T[]> {
  const { data, error } = await query;
  if (error) {
    console.error(`[supabase${context ? `:${context}` : ""}]`, error.message, error.details);
  }
  return (data as T[] | null) ?? fallback;
}

export async function safeQuerySingle<T = any>(
  query: any,
  fallback: T | null = null,
  context?: string
): Promise<T | null> {
  const { data, error } = await query;
  if (error && error.code !== "PGRST116") {
    // PGRST116 = no rows found (maybeSingle) — not an error
    console.error(`[supabase${context ? `:${context}` : ""}]`, error.message);
  }
  return (data as T | null) ?? fallback;
}

export async function safeQueryAll<T>(
  queryFn: (from: number, to: number) => any,
  context?: string,
  pageSize = 1000
): Promise<T[]> {
  const results: T[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await queryFn(from, from + pageSize - 1);
    if (error) {
      console.error(`[supabase:${context ?? "paginated"}]`, error.message);
      break;
    }
    if (!data || (data as T[]).length === 0) break;
    results.push(...(data as T[]));
    if ((data as T[]).length < pageSize) break;
    from += pageSize;
  }
  return results;
}
