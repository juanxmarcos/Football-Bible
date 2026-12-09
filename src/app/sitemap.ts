import type { MetadataRoute } from "next";
import { siteConfig } from "../../site.config";
import { locales, type Locale } from "@/lib/i18n";
import { getCompetition, listCompetitions } from "@/lib/data/competitions";
import { listPeopleSlugs } from "@/lib/data/people";
import { getTranslations, unwrap } from "@/lib/data/shared";
import { supabasePublic } from "@/lib/supabase/public";
import { FEATURED_COMPARISONS, FEATURED_EDITIONS } from "@/lib/featured";
import { segmentOf, urls } from "@/lib/urls";

/** People per sitemap file: up to four addresses each (two languages, and a few people are both player and manager), kept under the 50,000 a file may hold. */
const PEOPLE_PER_FILE = 10000;

/** One file for everything except people, then as many people files as needed. Served at /sitemap/<id>.xml. */
export async function generateSitemaps() {
  const people = (await listPeopleSlugs()).length;
  return [{ id: "main" }, ...Array.from({ length: Math.max(1, Math.ceil(people / PEOPLE_PER_FILE)) }, (_, i) => ({ id: `people-${i}` }))];
}

/** Every indexable page in every language, with its alternates. */
export default async function sitemap(props: { id: Promise<string> }): Promise<MetadataRoute.Sitemap> {
  const id = await props.id;
  const entries: MetadataRoute.Sitemap = [];
  const add = (paths: Record<Locale, string>, priority: number) => {
    for (const locale of locales) {
      entries.push({
        url: `${siteConfig.url}${paths[locale]}`,
        priority,
        alternates: { languages: Object.fromEntries(locales.map((l) => [l, `${siteConfig.url}${paths[l]}`])) },
      });
    }
  };
  const both = (fn: (l: Locale) => string) => ({ en: fn("en"), es: fn("es") });

  if (id.startsWith("people-")) {
    const page = Number(id.slice("people-".length));
    for (const person of (await listPeopleSlugs()).slice(page * PEOPLE_PER_FILE, (page + 1) * PEOPLE_PER_FILE)) {
      if (person.isPlayer) add(both((l) => urls.player(l, person.slug)), 0.6);
      if (person.isManager) add(both((l) => urls.manager(l, person.slug)), 0.6);
    }
    return entries;
  }

  add(both(urls.home), 1);
  add(both(urls.competitions), 0.8);
  add(both(urls.clubs), 0.8);

  for (const item of await listCompetitions("en")) {
    const competition = await getCompetition("en", item.slug);
    if (!competition) continue;
    add(both((l) => urls.competition(l, competition.slugs[l])), 0.9);
    // The roll of honour by team is a page of its own once there is a history to tally.
    if (competition.seasons.filter((s) => s.winner).length >= 10) add(both((l) => urls.competitionWinners(l, competition.slugs[l])), 0.7);
    for (const pair of FEATURED_EDITIONS.filter((p) => p.competition === competition.slugs.en)) add(both((l) => urls.editions(l, competition.slugs[l], pair.editions[0], pair.editions[1])), 0.7);
    for (const season of competition.seasons.filter((s) => s.hasDetail)) {
      add(both((l) => urls.season(l, competition.slugs[l], season.slug)), season.isCurrent ? 0.8 : 0.5);
    }
  }

  add(both(urls.nationalTeams), 0.8);
  add(both(urls.howWeGrade), 0.6);
  add(both(urls.compare), 0.6);
  for (const segment of ["clubs", "national-teams", "players", "managers"]) {
    add(both((l) => urls.rankings(l, segment)), 0.8);
    add(both((l) => urls.compare(l, segment)), 0.5);
  }
  // The hand-picked comparisons are real landing pages; the rest of the compare space is built on demand and left out.
  for (const pair of FEATURED_COMPARISONS) add(both((l) => urls.compare(l, segmentOf(pair.type), pair.slugs)), 0.7);
  add(both(urls.coverage), 0.4);

  // In pages: the API returns at most 1,000 rows and there are more teams than that.
  const teams: { id: number; slug: string; kind: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = unwrap(await supabasePublic.from("teams").select("id, slug, kind").eq("hidden", false).order("id").range(from, from + 999), "sitemap teams");
    teams.push(...rows);
    if (rows.length < 1000) break;
  }
  const teamTr = await getTranslations("team", teams.map((c) => c.id), "es");
  for (const team of teams) {
    const es = { kind: team.kind, slug: teamTr.get(team.id)?.slug ?? team.slug };
    add({ en: urls.team("en", team), es: urls.team("es", es) }, 0.7);
  }

  return entries;
}
