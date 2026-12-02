import Link from "next/link";
import { ScoreRing } from "@/components/Grades";
import { ScrollRow } from "@/components/ScrollRow";
import { PersonBadge, TeamBadge } from "@/components/TeamLink";
import { getFeaturedComparisons } from "@/lib/data/featured";
import { getDictionary, type Locale } from "@/lib/i18n";
import { segmentOf, urls } from "@/lib/urls";

/** Ready-made comparisons as cards: both sides with their headline grade, one tap from the full table. */
export async function FeaturedComparisons({ locale }: { locale: Locale }) {
  const t = getDictionary(locale);
  const { pairs: loaded, labels } = await getFeaturedComparisons(locale);
  if (loaded.length === 0) return null;
  return (
    <section aria-labelledby="featured-comparisons">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id="featured-comparisons" className="display text-2xl">{t.home.comparisons}</h2>
        <Link href={urls.compare(locale)} className="shrink-0 text-sm font-medium text-accent hover:underline">{t.home.compareYourOwn} →</Link>
      </div>
      {/* Two rows that scroll sideways together, so there is more to swipe through before the full compare page. */}
      <ScrollRow as="ul" previousLabel={t.common.previous} nextLabel={t.common.next} className="-mx-4 grid snap-x auto-cols-[minmax(17rem,1fr)] grid-flow-col grid-rows-2 gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0 lg:auto-cols-[calc((100%-1.5rem)/3)]">
        {loaded.map((c) => {
          const isTeam = c.type === "club" || c.type === "national_team";
          return (
            <li key={c.sides.map((e) => e.slug).join("-")} className="snap-start">
              <Link href={urls.compare(locale, segmentOf(c.type), c.sides.map((e) => e.slug))} className="card flex items-center gap-2 bg-ink p-3 text-on-ink transition-shadow hover:shadow-md">
                {c.sides.map((e, i) => (
                  <span key={e.id} className={`flex min-w-0 flex-1 items-center gap-2 ${i === 1 ? "flex-row-reverse text-right" : ""}`}>
                    <span className="shrink-0">{isTeam ? <TeamBadge team={{ id: e.id, name: e.name, kind: c.type === "club" ? "club" : "national" }} size="lg" /> : <PersonBadge name={e.name} photo={e.photo} />}</span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold leading-tight [overflow-wrap:anywhere]">{e.name}</span>
                      <span className={`mt-1 flex ${i === 1 ? "justify-end" : ""}`}><ScoreRing value={e.grade} labels={labels} size="sm" /></span>
                    </span>
                    {i === 0 && <span className="ml-auto shrink-0 px-1 text-xs font-semibold uppercase text-on-ink-muted">{t.grades.vs}</span>}
                  </span>
                ))}
              </Link>
            </li>
          );
        })}
      </ScrollRow>
    </section>
  );
}
