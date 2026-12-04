import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let admin: SupabaseClient | null = null;

/** Service client (secret key). Server-only: bypasses RLS for secrets, ops log and writes. */
export function supabaseAdmin(): SupabaseClient {
  const url = process.env.RTA_SUPABASE_URL;
  const key = process.env.RTA_SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("RTA_SUPABASE_SECRET_KEY is not set on the server");
  admin ??= createClient(url, key, { auth: { persistSession: false } });
  return admin;
}

export async function logOp(node: string, status: "ok" | "warn" | "error", message: string, detail?: unknown) {
  try {
    await supabaseAdmin().from("ops_log").insert({ node, status, message, detail: detail ?? null });
  } catch {
    /* logging must never break the caller */
  }
}

export async function getSecret(key: string): Promise<{ value: string; updatedAt: string } | null> {
  const { data } = await supabaseAdmin().from("app_secrets").select("value,updated_at").eq("key", key).maybeSingle();
  return data ? { value: data.value as string, updatedAt: data.updated_at as string } : null;
}

export async function setSecret(key: string, value: string) {
  const { error } = await supabaseAdmin()
    .from("app_secrets")
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw new Error(error.message);
}

let pub: SupabaseClient | null = null;

/** Read-only client (publishable key) for public tables. */
export function supabasePublic(): SupabaseClient {
  const url = process.env.RTA_SUPABASE_URL;
  const key = process.env.RTA_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase URL / publishable key are not set");
  pub ??= createClient(url, key, { auth: { persistSession: false } });
  return pub;
}
