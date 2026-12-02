/** Club and national spells of a player: npx tsx --env-file=.env.local scripts/tools/spells-of.ts cristiano-ronaldo */
import { db } from "../import/lib/db";
(async () => {
  const { data: p } = await db().from("people").select("id, name, retired").eq("slug", process.argv[2]).single();
  const { data } = await db().from("player_spells").select("team_name, team_id, start_year, end_year, is_current, is_national, is_youth, source").eq("person_id", p!.id).order("start_year");
  console.log(p!.name, "retired:", p!.retired);
  for (const s of data ?? []) console.log(`  ${s.start_year ?? "?"}-${s.end_year ?? ""} ${s.team_name} team=${s.team_id ?? "-"}${s.is_current ? " CURRENT" : ""}${s.is_national ? " national" : ""}${s.is_youth ? " youth" : ""} [${s.source}]`);
})();
