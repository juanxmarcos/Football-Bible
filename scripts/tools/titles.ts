/** Title counts per club or nation for competitions: npx tsx --env-file=.env.local scripts/tools/titles.ts la-liga serie-a */
import { db } from "../import/lib/db";
(async () => {
  for (const slug of process.argv.slice(2)) {
    const { data: c } = await db().from("competitions").select("id").eq("slug", slug).single();
    if (!c) { console.log(slug, "not found"); continue; }
    const { data } = await db().from("seasons").select("slug, start_year, is_current, teams!seasons_winner_team_id_fkey(name)").eq("competition_id", c.id).order("start_year").limit(1000);
    const count = new Map<string, number>();
    const blank: string[] = [];
    for (const s of data ?? []) { const n = (s.teams as unknown as { name: string } | null)?.name; if (n) count.set(n, (count.get(n) ?? 0) + 1); else if (!s.is_current) blank.push(s.slug as string); }
    console.log(`${slug} (${data?.length} seasons): ${[...count].sort((a, b) => b[1] - a[1]).slice(0, 9).map(([n, v]) => `${n} ${v}`).join(", ")}${blank.length ? ` | no winner: ${blank.join(",")}` : ""}`);
  }
})();
