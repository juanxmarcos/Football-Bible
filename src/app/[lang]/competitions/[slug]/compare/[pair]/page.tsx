import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CompetitionLogo } from "@/components/CompetitionGroups";
import { PageHero } from "@/components/PageHero";
import { Initials, TeamLink } from "@/components/TeamLink";
import { getDictionary, isLocale, locales, type Locale } from "@/lib/i18n";
import { FEATURED_EDITIONS } from "@/lib/featured";
import { getCompetition, getEditionSummary, type EditionSummary, type MatchRow } from "@/lib/data/competitions";
import { getCompetitionBanner } from "@/lib/data/shared";
import { formatNumber } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

type Props = PageProps<"/[lang]/competitions/[slug]/compare/[pair]">;

/** The curated pairs are built ahead of time; any other pair on first visit, then cached. */
export async function generateStaticParams() {
  const all = await Promise.all(locales.map(async (lang) => Promise.all(FEATURED_EDITIONS.map(async (f) => {
    const competition = await getCompetition(lang, f.competition);
    return competition ? [{ lang, slug: competition.slug, pair: `${f.editions[0]}-vs-${f.editions[1]}` }] : [];
  }))));
  return all.flat(2);
}

async function load(params: Props["params"]) {
  const { lang, slug, pair } = await params;
  if (!isLocale(lang)) return null;
  const competition = await getCompetition(lang, slug);
  if (!competition) return null;
  const [first, second, ...rest] = pair.split("-vs-");
  if (!first || !second || rest.length || first === second) return null;
  // Whatever order was asked for, the page reads earlier edition first.
  const picked = [first, second].map((s) => competition.seasons.find((x) => x.slug === s));
  if (!picked[0] || !picked[1]) return null;
  const [a, b] = (picked as NonNullable<(typeof picked)[number]>[]).sort((x, y) => x.startYear - y.startYear || x.slug.localeCompare(y.slug));
  const [ea, eb] = await Promise.all([getEditionSummary(lang, competition.id, a.slug, a.runnerUp), getEditionSummary(lang, competition.id, b.slug, b.runnerUp)]);
  if (!ea || !eb) return null;
  const detailed = competition.seasons.filter((s) => s.hasDetail && s.winner);
  // Consecutive editions are the comparisons people look for; any other pair is a view, not a destination.
  const consecutive = Math.abs(detailed.findIndex((s) => s.slug === a.slug) - detailed.findIndex((s) => s.slug === b.slug)) === 1;
  return { lang, competition, a: ea, b: eb, detailed, consecutive, asked: [first, second] };
}

// Written by hand: the server's number formatting does not carry every locale.
const decimal = (n: number, lang: Locale) => n.toFixed(2).replace(".", lang === "es" ? "," : ".");
const rate = (e: EditionSummary, lang: Locale) => decimal(e.goals / e.matches, lang);

function leadText(lang: Locale, name: string, a: EditionSummary, b: EditionSummary): string {
  const t = getDictionary(lang).edition;
  const head = t.compareLead(name, a.label, a.matches, a.goals, rate(a, lang), b.label, b.matches, b.goals, rate(b, lang));
  return a.winner && b.winner ? `${head} ${t.compareChampions(a.label, a.winner.name, b.label, b.winner.name)}` : head;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load(params);
  if (!data) return {};
  const { lang, competition, a, b, consecutive } = data;
  const t = getDictionary(lang);
  const meta = pageMetadata(lang, t.edition.compareTitle(competition.name, a.label, b.label), `${leadText(lang, competition.name, a, b)} ${t.edition.compareDescription(competition.name, a.label, b.label)}`.slice(0, 300), {
    en: urls.editions("en", competition.slugs.en, a.slug, b.slug), es: urls.editions("es", competition.slugs.es, a.slug, b.slug),
  });
  return consecutive ? meta : { ...meta, robots: { index: false, follow: true } };
}

async function Score({ match, lang, pens }: { match: MatchRow | null; lang: Locale; pens: string }) {
  if (!match) return <span className="text-muted">–</span>;
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
      <TeamLink team={match.home} locale={lang} />
      <span className="font-mono tabular-nums">{match.homeScore}–{match.awayScore}</span>
      <TeamLink team={match.away} locale={lang} />
      {match.homePens !== null && match.awayPens !== null && <span className="text-xs text-muted">({match.homePens}–{match.awayPens} {pens})</span>}
    </span>
  );
}

export default async function EditionComparePage({ params }: Props) {
  const data = await load(params);
  if (!data) notFound();
  const { lang, competition, a, b, detailed } = data;
  const t = getDictionary(lang);
  const e = t.edition;
  const sides = [a, b];
  const numbers: [string, (x: EditionSummary) => number, (n: number) => string][] = [
    [e.teams, (x) => x.teams, (n) => String(n)],
    [e.matches, (x) => x.matches, (n) => String(n)],
    [e.goals, (x) => x.goals, (n) => formatNumber(n, lang)],
    [e.goalsPerMatch, (x) => x.goals / x.matches, (n) => decimal(n, lang)],
    [e.draws, (x) => x.draws, (n) => String(n)],
    [e.shootouts, (x) => x.shootouts, (n) => String(n)],
  ];
  // Only the size of an edition is marked larger or smaller; draws and shoot-outs are plain counts.
  const plain = new Set([e.draws, e.shootouts]);
  const cell = "px-2 py-2 align-top sm:px-3";

  return (
    <div>
      <PageHero locale={lang} banner={await getCompetitionBanner(competition.id, competition.slugs.en)} crumbs={[
        { name: t.common.home, href: urls.home(lang) },
        { name: t.nav.competitions, href: urls.competitions(lang) },
        { name: competition.name, href: urls.competition(lang, competition.slug) },
        { name: `${a.label} ${t.grades.vs} ${b.label}`, href: urls.editions(lang, competition.slug, a.slug, b.slug) },
      ]} title={e.compareTitle(competition.name, a.label, b.label)}
        badge={competition.logoUrl ? <CompetitionLogo url={competition.logoUrl} size={64} /> : <Initials name={competition.name} size="lg" />} />

      <section aria-labelledby="short-answer" className="card mb-6 max-w-3xl p-4">
        <h2 id="short-answer" className="text-xs font-semibold uppercase tracking-widest text-muted">{t.grades.answerTitle}</h2>
        <p className="mt-1.5 leading-relaxed">{leadText(lang, competition.name, a, b)}</p>
        <p className="mt-2 text-xs text-muted">{e.scope} <Link href={urls.coverage(lang)} className="text-accent hover:underline">{t.common.coverageTitle} →</Link></p>
      </section>

      <div className="card overflow-x-auto">
        <table className="w-full table-fixed text-[13px] sm:text-sm">
          <thead className="border-b border-border text-xs text-muted">
            <tr>
              <th scope="col" className="w-[5.5rem] px-2 py-2 text-left font-medium sm:w-1/4 sm:px-3">{e.measure}</th>
              {sides.map((s) => (
                <th key={s.slug} scope="col" className="px-2 py-2 text-left sm:px-3">
                  <Link href={urls.season(lang, competition.slug, s.slug)} className="font-mono text-base font-semibold text-foreground hover:text-accent hover:underline">{s.label}</Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            <tr>
              <th scope="row" className={`${cell} text-left font-medium`}>{t.competition.champion}</th>
              {sides.map((s) => <td key={s.slug} className={`${cell} font-semibold`}>{s.winner ? <TeamLink team={s.winner} locale={lang} /> : "–"}</td>)}
            </tr>
            <tr>
              <th scope="row" className={`${cell} text-left font-medium`}>{t.competition.runnerUp}</th>
              {sides.map((s) => <td key={s.slug} className={cell}>{s.runnerUp ? <TeamLink team={s.runnerUp} locale={lang} /> : "–"}</td>)}
            </tr>
            <tr>
              <th scope="row" className={`${cell} text-left font-medium`}>{e.final}</th>
              {sides.map((s) => <td key={s.slug} className={cell}><Score match={s.final} lang={lang} pens={t.rounds.pens} /></td>)}
            </tr>
            {numbers.map(([label, value, show]) => {
              const [va, vb] = [value(a), value(b)];
              return (
                <tr key={label}>
                  <th scope="row" className={`${cell} text-left font-medium`}>{label}</th>
                  {[va, vb].map((v, i) => <td key={i} className={`${cell} font-mono tabular-nums ${plain.has(label) ? "" : v > (i === 0 ? vb : va) ? "font-semibold text-foreground" : "text-muted"}`}>{show(v)}</td>)}
                </tr>
              );
            })}
            <tr>
              <th scope="row" className={`${cell} text-left font-medium`}>{e.biggestWin}</th>
              {sides.map((s) => <td key={s.slug} className={cell}><Score match={s.biggestWin} lang={lang} pens={t.rounds.pens} /></td>)}
            </tr>
            <tr>
              <th scope="row" className={`${cell} text-left font-medium`}>{e.highestScoring}</th>
              {sides.map((s) => <td key={s.slug} className={cell}><Score match={s.highestScoring} lang={lang} pens={t.rounds.pens} /></td>)}
            </tr>
            <tr>
              <th scope="row" className={`${cell} text-left font-medium`}>{e.topScorers}</th>
              {sides.map((s) => (
                <td key={s.slug} className={cell}>
                  {s.scorers.length === 0 ? <span className="text-muted">–</span> : (
                    <ol className="space-y-0.5">
                      {s.scorers.map((p) => <li key={`${p.name}|${p.team.id}`} className="break-words"><span className="font-mono tabular-nums">{p.goals}</span> {p.name} <span className="text-xs text-muted">({p.team.name})</span></li>)}
                    </ol>
                  )}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row" className={`${cell} text-left font-medium`}><span className="sr-only">{e.fullEdition}</span></th>
              {sides.map((s) => <td key={s.slug} className={cell}><Link href={urls.season(lang, competition.slug, s.slug)} className="text-accent hover:underline">{e.fullEdition} →</Link></td>)}
            </tr>
          </tbody>
        </table>
      </div>

      {detailed.length > 2 && (
        <nav aria-labelledby="other-editions" className="mt-8">
          <h2 id="other-editions" className="mb-2 text-xl font-bold tracking-tight">{e.compareOthers}</h2>
          <ul className="flex flex-wrap gap-2 text-sm">
            {detailed.slice(0, -1).map((s, i) => {
              const older = detailed[i + 1];
              const current = older.slug === a.slug && s.slug === b.slug;
              return (
                <li key={s.id}>
                  {current
                    ? <span aria-current="page" className="inline-block rounded-full border border-accent bg-accent/10 px-3 py-1 font-mono tabular-nums">{older.label} {t.grades.vs} {s.label}</span>
                    : <Link href={urls.editions(lang, competition.slug, older.slug, s.slug)} className="inline-block rounded-full border border-border px-3 py-1 font-mono tabular-nums hover:border-accent hover:text-accent">{older.label} {t.grades.vs} {s.label}</Link>}
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </div>
  );
}
