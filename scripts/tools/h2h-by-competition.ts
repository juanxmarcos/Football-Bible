/** Matches between two teams by competition: npx tsx --env-file=.env.local scripts/tools/h2h-by-competition.ts brazil argentina */
import { db } from "../import/lib/db";
(async () => {
  const [a, b] = process.argv.slice(2);
  const { data: teams } = await db().from("teams").select("id, slug").in("slug", [a, b]);
  const [x, y] = [teams!.find((t) => t.slug === a)!.id, teams!.find((t) => t.slug === b)!.id];
  const { data } = await db().from("matches").select("status, seasons!inner(competitions!inner(slug))").or(`and(home_team_id.eq.${x},away_team_id.eq.${y}),and(home_team_id.eq.${y},away_team_id.eq.${x})`).limit(1000);
  const by = new Map<string, number>();
  for (const m of data ?? []) { const k = `${(m.seasons as unknown as { competitions: { slug: string } }).competitions.slug}/${m.status}`; by.set(k, (by.get(k) ?? 0) + 1); }
  console.log(`${a} v ${b}: ${data?.length} — ${[...by].map(([k, n]) => `${k} ${n}`).join(", ")}`);
})();
