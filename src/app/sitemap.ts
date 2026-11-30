import type { MetadataRoute } from "next";
import { siteConfig } from "../../site.config";
import { locales, type Locale } from "@/lib/i18n";
import { getCompetition, listCompetitions } from "@/lib/data/competitions";
import { listPeopleSlugs } from "@/lib/data/people";
import { getTranslations, unwrap } from "@/lib/data/shared";
import { supabasePublic } from "@/lib/supabase/public";
import { urls } from "@/lib/urls";

/** Every indexable page in every language, with its alternates. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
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

  add(both(urls.home), 1);
  add(both(urls.competitions), 0.8);
  add(both(urls.clubs), 0.8);

  for (const item of await listCompetitions("en")) {
    const competition = await getCompetition("en", item.slug);
    if (!competition) continue;
    add(both((l) => urls.competition(l, competition.slugs[l])), 0.9);
    for (const season of competition.seasons.filter((s) => s.hasDetail)) {
      add(both((l) => urls.season(l, competition.slugs[l], season.slug)), season.isCurrent ? 0.8 : 0.5);
    }
  }

  const clubs = unwrap(await supabasePublic.from("teams").select("id, slug").eq("kind", "club").order("id").limit(5000), "sitemap clubs");
  const clubTr = await getTranslations("team", clubs.map((c) => c.id), "es");
  for (const club of clubs) add({ en: urls.club("en", club.slug), es: urls.club("es", clubTr.get(club.id)?.slug ?? club.slug) }, 0.7);

  for (const person of await listPeopleSlugs()) {
    if (person.isPlayer) add(both((l) => urls.player(l, person.slug)), 0.6);
    if (person.isManager) add(both((l) => urls.manager(l, person.slug)), 0.6);
  }

  return entries;
}
