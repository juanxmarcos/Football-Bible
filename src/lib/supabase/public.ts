import { createClient } from "@supabase/supabase-js";

/**
 * Read-only client for public pages. It carries no cookies or session, so pages that
 * use it can be statically generated and cached.
 */
export const supabasePublic = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
