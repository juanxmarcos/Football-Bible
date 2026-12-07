/**
 * The league files name some clubs in a short form ("Antalya", "Raith Rvs"). This gives each its proper identity:
 * the Wikipedia article is looked up for its Wikidata item; if we already hold that club, the season records are
 * moved onto it, otherwise the short-named page takes the proper name and item. Nothing is deleted. Safe to run again.
 * Usage: npm run fix:league-clubs -- [--dry-run]
 */
import { db, runJob } from "./lib/db";
import { slugify } from "./lib/slug";
import { itemsOf } from "./lib/wikibox";

const DRY = process.argv.includes("--dry-run");
/** country, name in the file, Wikipedia article, name to show. */
const CLUBS: [string, string, string, string][] = [
  ["Belgium", "Aalst", "S.C. Eendracht Aalst", "Eendracht Aalst"], ["Belgium", "Bergen", "R.A.E.C. Mons (1910)", "RAEC Mons"], ["Belgium", "Geel", "K.F.C. Verbroedering Geel", "Verbroedering Geel"],
  ["Belgium", "Germinal", "Beerschot A.C.", "Germinal Beerschot"], ["Belgium", "Heusden Zolder", "K. Beringen-Heusden-Zolder", "Heusden-Zolder"], ["Belgium", "Louvieroise", "R.A.A. Louviéroise", "RAA Louviéroise"],
  ["Belgium", "Mechelen", "K.V. Mechelen", "KV Mechelen"], ["Belgium", "Mouscron-Peruwelz", "Royal Excel Mouscron", "Royal Excel Mouscron"], ["Belgium", "Royal Union Saint-Gilloise", "Royale Union Saint-Gilloise", "Union Saint-Gilloise"],
  ["Greece", "Apollon", "Apollon Smyrnis F.C.", "Apollon Smyrnis"], ["Greece", "Chalkidona", "Chalkidona F.C.", "Chalkidona"], ["Greece", "Doxa", "Doxa Drama F.C.", "Doxa Drama"], ["Greece", "Eleysina", "Panelefsiniakos F.C.", "Panelefsiniakos"],
  ["Greece", "Eth Asteras", "Ethnikos Asteras F.C.", "Ethnikos Asteras"], ["Greece", "Ethnikos", "Ethnikos Piraeus F.C.", "Ethnikos Piraeus"], ["Greece", "Giannina", "PAS Giannina F.C.", "PAS Giannina"], ["Greece", "Yiannina", "PAS Giannina F.C.", "PAS Giannina"],
  ["Greece", "Heracles", "Iraklis F.C.", "Iraklis"], ["Greece", "Kalamaria", "Apollon Pontou F.C.", "Apollon Kalamarias"], ["Greece", "Kalithea", "Kallithea F.C.", "Kallithea"], ["Greece", "Kallonis", "AEL Kalloni F.C.", "AEL Kalloni"],
  ["Greece", "Kifisia", "Kifisia F.C.", "Kifisia"], ["Greece", "Olympiakos Volou", "Olympiacos Volos F.C.", "Olympiacos Volos"], ["Greece", "Panahaiki", "Panachaiki F.C.", "Panachaiki"], ["Greece", "Proodeftiki", "Proodeftiki F.C.", "Proodeftiki"],
  ["Greece", "Proodeytiki", "Proodeftiki F.C.", "Proodeftiki"], ["Greece", "Thrasyvoulos", "Thrasyvoulos F.C.", "Thrasyvoulos"], ["Greece", "Veroia", "Veria F.C.", "Veria"],
  ["Scotland", "Inverness C", "Inverness Caledonian Thistle F.C.", "Inverness Caledonian Thistle"], ["Scotland", "Partick", "Partick Thistle F.C.", "Partick Thistle"], ["Scotland", "Raith Rvs", "Raith Rovers F.C.", "Raith Rovers"],
  ["Turkey", "A. Sebatspor", "Akçaabat Sebatspor", "Akçaabat Sebatspor"], ["Turkey", "Ad. Demirspor", "Adana Demirspor", "Adana Demirspor"], ["Turkey", "Antalya", "Antalyaspor", "Antalyaspor"], ["Turkey", "Buyuksehyr", "İstanbul Başakşehir F.K.", "İstanbul Başakşehir"],
  ["Turkey", "Diyarbakirspor", "Diyarbakırspor", "Diyarbakırspor"], ["Turkey", "Erciyesspor", "Kayseri Erciyesspor", "Kayseri Erciyesspor"], ["Turkey", "Goztep", "Göztepe S.K.", "Göztepe"], ["Turkey", "Hacettepespor", "Hacettepe S.K.", "Hacettepe"],
  ["Turkey", "Oftasspor", "Hacettepe S.K.", "Hacettepe"], ["Turkey", "Karsiyaka", "Karşıyaka S.K.", "Karşıyaka"], ["Turkey", "Kayseri", "Kayserispor", "Kayserispor"], ["Turkey", "Sariyer", "Sarıyer S.K.", "Sarıyer"],
  ["Turkey", "Siirt Jet-PA", "Siirtspor", "Siirtspor"], ["Turkey", "Zeytinburnu", "Zeytinburnuspor", "Zeytinburnuspor"], ["Turkey", "P. Ofisi", "Petrol Ofisi S.K.", "Petrol Ofisi"],
  ["United States", "Montreal Impact", "CF Montréal", "CF Montréal"], ["United States", "Toronto FC", "Toronto FC", "Toronto FC"], ["United States", "Vancouver Whitecaps", "Vancouver Whitecaps FC", "Vancouver Whitecaps FC"],
];

runJob("fix-league-clubs", "wikipedia", async () => {
  const stats = { renamed: 0, moved: 0, notFound: 0, noArticle: 0 };
  const items = await itemsOf([...new Set(CLUBS.map((c) => c[2]))]);
  const { data: countries } = await db().from("countries").select("id, name");
  const canada = countries!.find((c) => c.name === "Canada")?.id as number | undefined;
  for (const [country, short, article, name] of CLUBS) {
    const countryId = countries!.find((c) => c.name === country)!.id as number;
    const { data: row } = await db().from("teams").select("id").eq("kind", "club").eq("country_id", countryId).eq("name", short).is("wikidata_id", null).maybeSingle();
    if (!row) { stats.notFound++; continue; }
    const q = items.get(article);
    if (!q) { stats.noArticle++; console.log(`${short}: no article "${article}"`); continue; }
    const { data: held } = await db().from("teams").select("id, name").eq("kind", "club").eq("wikidata_id", q).maybeSingle();
    if (!held) {
      console.log(`${short}: renamed ${name}`);
      if (!DRY) {
        const slug = slugify(name);
        const { data: taken } = await db().from("teams").select("id").eq("kind", "club").eq("slug", slug).maybeSingle();
        const { error } = await db().from("teams").update({ name, official_name: article, wikidata_id: q, ...(taken ? {} : { slug }), ...(country === "United States" && canada ? { country_id: canada } : {}) }).eq("id", row.id);
        if (error) throw new Error(`${short}: ${error.message}`);
      }
      stats.renamed++;
      continue;
    }
    console.log(`${short}: records moved to ${held.name}`);
    if (!DRY) {
      for (const [table, column] of [["matches", "home_team_id"], ["matches", "away_team_id"], ["standings", "team_id"], ["season_teams", "team_id"], ["seasons", "winner_team_id"], ["seasons", "runner_up_team_id"], ["seasons", "third_team_id"]] as const) {
        const { error } = await db().from(table).update({ [column]: held.id }).eq(column, row.id);
        if (error) throw new Error(`${short} ${table}.${column}: ${error.message}`);
      }
    }
    stats.moved++;
  }
  return stats;
});
