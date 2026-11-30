import { NextResponse, type NextRequest } from "next/server";
import { isLocale } from "@/lib/i18n";
import { supabasePublic } from "@/lib/supabase/public";
import { urls } from "@/lib/urls";

export type SearchHit = { id?: number; type: "club" | "national_team" | "player" | "manager" | "competition"; name: string; subtitle: string | null; href: string };

/** Typeahead search: GET /api/search?q=ars&lang=en -> up to five results per type. */
export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 60);
  const lang = request.nextUrl.searchParams.get("lang") ?? "en";
  const withIds = request.nextUrl.searchParams.get("ids") === "1"; // the admin area needs database ids
  if (!isLocale(lang) || q.length < 2) return NextResponse.json({ results: [] });

  const { data, error } = await supabasePublic.rpc("search_entities", { q, loc: lang, max_per_type: 5 });
  if (error) return NextResponse.json({ results: [], error: "search failed" }, { status: 500 });

  const href = (type: SearchHit["type"], slug: string) =>
    type === "club" ? urls.club(lang, slug)
    : type === "player" ? urls.player(lang, slug)
    : type === "manager" ? urls.manager(lang, slug)
    : type === "competition" ? urls.competition(lang, slug)
    : urls.nationalTeam(lang, slug);

  const results: SearchHit[] = (data as { entity_type: SearchHit["type"]; entity_id: number; name: string; slug: string; subtitle: string | null }[])
.map((row) => ({ ...(withIds ? { id: row.entity_id } : {}), type: row.entity_type, name: row.name, subtitle: row.subtitle, href: href(row.entity_type, row.slug) }));
  return NextResponse.json({ results }, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
}
