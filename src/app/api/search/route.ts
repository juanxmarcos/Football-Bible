import { NextResponse, type NextRequest } from "next/server";
import { isLocale } from "@/lib/i18n";
import { searchEntities } from "@/lib/data/search";
import { urls } from "@/lib/urls";

export type SearchHit = { id?: number; type: "club" | "national_team" | "player" | "manager" | "competition"; name: string; subtitle: string | null; href: string };

/** Typeahead search: GET /api/search?q=ars&lang=en -> up to five results per type. */
export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 60);
  const lang = request.nextUrl.searchParams.get("lang") ?? "en";
  const withIds = request.nextUrl.searchParams.get("ids") === "1"; // the admin area needs database ids
  if (!isLocale(lang) || q.length < 2) return NextResponse.json({ results: [] });

  const data = await searchEntities(q, lang, 5);
  if (!data) return NextResponse.json({ results: [], error: "search failed" }, { status: 500 });

  const href = (type: SearchHit["type"], slug: string) =>
    type === "club" ? urls.club(lang, slug)
    : type === "player" ? urls.player(lang, slug)
    : type === "manager" ? urls.manager(lang, slug)
    : type === "competition" ? urls.competition(lang, slug)
    : urls.nationalTeam(lang, slug);

  const results: SearchHit[] = data.map((row) => ({ ...(withIds ? { id: row.entity_id } : {}), type: row.entity_type, name: row.name, subtitle: row.subtitle, href: href(row.entity_type, row.slug) }));
  return NextResponse.json({ results }, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
}
