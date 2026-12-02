import { createClient } from "@supabase/supabase-js";

/**
 * Reads are retried when the database cancels a statement for taking too long, which happens when a build
 * asks for many pages at once while an import is writing. Two more tries, a little apart, then the error stands.
 */
async function patientFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const read = !init?.method || init.method === "GET" || init.method === "HEAD" || String(input).includes("/rpc/");
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(input, init);
    if (!read || attempt >= 2 || response.status < 500) return response;
    const body = await response.clone().text();
    if (!/statement timeout|57014/.test(body)) return response;
    await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
  }
}

/**
 * Read-only client for public pages. It carries no cookies or session, so pages that
 * use it can be statically generated and cached.
 */
export const supabasePublic = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: patientFetch } },
);
