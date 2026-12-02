import Link from "next/link";
import { ScoreRing } from "@/components/Grades";
import { PersonBadge, TeamBadge } from "@/components/TeamLink";
import { getComparison } from "@/lib/data/compare";
import type { EntityType } from "@/lib/data/grades";
import { getDictionary, type Locale } from "@/lib/i18n";
import { segmentOf, urls } from "@/lib/urls";

/** The match-ups readers ask about most, hand-picked. A pair is skipped if either side is missing. */
const PAIRS: { type: EntityType; slugs: [string, string] }[] = [
  { type: "player", slugs: ["lionel-messi", "cristiano-ronaldo"] },
  { type: "club", slugs: ["real-madrid", "barcelona"] },
  { type: "national_team", slugs: ["brazil", "argentina"] },
  { type: "manager", slugs: ["pep-guardiola", "jose-mourinho"] },
  { type: "player", slugs: ["pele", "diego-maradona"] },
  { type: "club", slugs: ["manchester-united", "liverpool"] },
];

/** Ready-made comparisons as cards: both sides with their headline grade, one tap from the full table. */
export async function FeaturedComparisons({ locale }: { locale: Locale }) {
  const t = getDictionary(locale);
  const loaded = (await Promise.all(PAIRS.map((p) => getComparison(locale, p.type, p.slugs).catch(() => null)))).filter((c): c is NonNullable<typeof c> => Boolean(c && c.entities.length === 2));
  if (loaded.length === 0) return null;
  return (
    <section aria-labelledby="featured-comparisons">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id="featured-comparisons" className="display text-2xl">{t.home.comparisons}</h2>
        <Link href={urls.compare(locale)} className="shrink-0 text-sm font-medium text-accent hover:underline">{t.home.compareYourOwn} →</Link>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {loaded.map((c) => {
          const overall = c.grades.find((g) => g.isOverall);
          const isTeam = c.type === "club" || c.type === "national_team";
          return (
            <li key={c.entities.map((e) => e.slug).join("-")}>
              <Link href={urls.compare(locale, segmentOf(c.type), c.entities.map((e) => e.slug))} className="card flex items-center gap-2 bg-ink p-3 text-on-ink transition-shadow hover:shadow-md">
                {c.entities.map((e, i) => (
                  <span key={e.id} className={`flex min-w-0 flex-1 items-center gap-2 ${i === 1 ? "flex-row-reverse text-right" : ""}`}>
                    <span className="shrink-0">{isTeam ? <TeamBadge team={{ id: e.id, name: e.name, kind: c.type === "club" ? "club" : "national" }} size="lg" /> : <PersonBadge name={e.name} photo={e.photo} />}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold leading-tight">{e.name}</span>
                      <span className={`mt-1 flex ${i === 1 ? "justify-end" : ""}`}><ScoreRing value={typeof overall?.values[i] === "number" ? (overall.values[i] as number) : null} labels={c.labels} size="sm" /></span>
                    </span>
                    {i === 0 && <span className="ml-auto shrink-0 px-1 text-xs font-semibold uppercase text-on-ink-muted">{t.grades.vs}</span>}
                  </span>
                ))}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
