import Link from "next/link";
import { ScrollRow } from "@/components/ScrollRow";
import { ScoreRing } from "@/components/Grades";
import { PersonBadge, TeamBadge } from "@/components/TeamLink";
import { getDictionary, type Locale } from "@/lib/i18n";
import { getRanking, type EntityType } from "@/lib/data/grades";
import { getPersonPhotos } from "@/lib/data/shared";
import { segmentOf, urls } from "@/lib/urls";

/** The best-graded entities of one type as score cards: a scrolling row on phones, a grid on desktop. */
export async function TopGraded({ type, locale, count = 15 }: { type: EntityType; locale: Locale; count?: number }) {
  const t = getDictionary(locale);
  const ranking = await getRanking(locale, type, "overall", null, count);
  if (!ranking || ranking.rows.length === 0) return null;
  const isTeam = type === "club" || type === "national_team";
  const photos = isTeam ? {} : await getPersonPhotos(ranking.rows.map((r) => r.id));
  return (
    <section aria-labelledby={`top-${type}`}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id={`top-${type}`} className="display text-2xl">{t.home.topGradedOf(t.grades.types[type].toLowerCase())}{" "}
          {/* Says which of the published measures the cards are ranked by. */}
          <span className="block text-sm font-normal normal-case tracking-normal text-muted sm:inline">{t.home.rankedBy(ranking.categories.find((c) => c.isOverall)?.name ?? "")}</span></h2>
        <Link href={urls.rankings(locale, segmentOf(type))} className="shrink-0 text-sm font-medium text-accent hover:underline">{t.home.seeAll} →</Link>
      </div>
      <ScrollRow as="ol" previousLabel={t.common.previous} nextLabel={t.common.next} className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
        {ranking.rows.map((row) => (
          <li key={row.id} className="w-40 shrink-0 snap-start lg:w-[calc((100%-3.75rem)/6)]">
            <Link href={urls.entity(locale, type, row.slug)} className="card flex h-full flex-col overflow-hidden transition-shadow hover:shadow-md">
              {/* Dark tile with the badge and the score ring in the corner, as on a poster card. */}
              <span className="relative flex h-24 items-center justify-center bg-ink">
                {isTeam ? <TeamBadge team={{ id: row.id, name: row.name, kind: type === "club" ? "club" : "national" }} size="lg" /> : <PersonBadge name={row.name} photo={photos[row.id]} />}
                <span className="absolute left-2 top-2 font-mono text-xs font-semibold text-on-ink-muted">{row.rank}</span>
                <span className="absolute -bottom-4 right-2"><ScoreRing value={row.values.overall ?? null} labels={ranking.labels} /></span>
              </span>
              <span className="flex flex-1 flex-col px-3 pb-3 pt-4">
                <span className="font-semibold leading-tight">{row.name}</span>
                {row.subtitle && <span className="mt-0.5 text-[11px] font-medium uppercase tracking-wide text-muted">{row.subtitle}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ScrollRow>
    </section>
  );
}
