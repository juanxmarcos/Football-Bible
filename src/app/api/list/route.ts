import { NextResponse, type NextRequest } from "next/server";
import { isLocale } from "@/lib/i18n";
import { getListEntries } from "@/lib/data/lists";
import { TYPE_SEGMENTS, type TypeSegment } from "@/lib/urls";

/** Names for the items of a reader's list: GET /api/list?type=players&items=pele.diego-maradona&lang=en */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const lang = params.get("lang") ?? "en";
  const type = params.get("type") ?? "";
  const items = (params.get("items") ?? "").split(".").filter((s) => /^[a-z0-9-]{1,80}$/.test(s));
  if (!isLocale(lang) || !(type in TYPE_SEGMENTS) || items.length === 0) return NextResponse.json({ entries: [] });
  const { entries } = await getListEntries(lang, TYPE_SEGMENTS[type as TypeSegment], items);
  return NextResponse.json({ entries: entries.map(({ name, slug }) => ({ name, slug })) });
}
