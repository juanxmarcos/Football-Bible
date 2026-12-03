import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CompetitionLogo } from "@/components/CompetitionGroups";
import { PageHero } from "@/components/PageHero";
import { Initials, TeamLink } from "@/components/TeamLink";
import { getDictionary, isLocale, locales, type Locale } from "@/lib/i18n";
import { getCompetition, listCompetitions, type CompetitionDetail, type SeasonSummary } from "@/lib/data/competitions";
import { getCompetitionBanner, type TeamRef } from "@/lib/data/shared";
import { formatDate } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

type Props = PageProps<"/[lang]/competitions/[slug]/winners">;

/** The tournaments for national teams are built ahead of time; the rest on first visit, then cached. */
export async function generateStaticParams() {
  const all = await Promise.all(locales.map(async (lang) => (await listCompetitions(lang)).filter((c) => c.scope === "national").map((c) => ({ lang, slug: c.slug }))));
  return all.flat();
}

/** A roll of honour is worth a page of its own once there is a history to tally. */
const MIN_EDITIONS = 10;

type Row = { team: TeamRef; won: SeasonSummary[]; lost: SeasonSummary[] };

function tally(competition: CompetitionDetail): { rows: Row[]; editions: number } {
  const byTeam = new Map<number, Row>();
  const row = (team: TeamRef) => byTeam.get(team.id) ?? byTeam.set(team.id, { team, won: [], lost: [] }).get(team.id)!;
  // Oldest first, so each team's years read in order.
  const decided = competition.seasons.filter((s) => s.winner).reverse();
  for (const s of decided) {
    row(s.winner!).won.push(s);
    if (s.runnerUp) row(s.runnerUp).lost.push(s);
  }
  const rows = [...byTeam.values()].sort((a, b) => b.won.length - a.won.length || b.lost.length - a.lost.length || a.team.name.localeCompare(b.team.name));
  return { rows, editions: decided.length };
}

function lead(competition: CompetitionDetail, rows: Row[], editions: number, lang: Locale): string {
  const t = getDictionary(lang).edition;
  const national = competition.teamKind === "national";
  const winners = rows.filter((r) => r.won.length > 0);
  const most = winners[0].won.length;
  const tops = winners.filter((r) => r.won.length === most);
  const list = new Intl.ListFormat(lang === "es" ? "es" : "en-GB", { type: "conjunction" });
  const head = tops.length === 1
    ? t.winnersLead(competition.name, tops[0].team.name, most, editions, winners.length, national)
    : t.winnersShared(competition.name, list.format(tops.map((r) => r.team.name)), most, editions, winners.length, national);
  const next = winners.slice(tops.length, tops.length + 3).map((r) => `${r.team.name} (${r.won.length})`);
  return next.length ? `${head} ${t.winnersNext(list.format(next))}` : head;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!isLocale(lang)) return {};
  const competition = await getCompetition(lang, slug);
  if (!competition) return {};
  const t = getDictionary(lang);
  const national = competition.teamKind === "national";
  const { rows, editions } = tally(competition);
  const meta = pageMetadata(lang, t.edition.winnersTitle(competition.name, national), editions > 0 ? `${lead(competition, rows, editions, lang)} ${t.edition.winnersDescription(competition.name, national)}`.slice(0, 300) : t.edition.winnersDescription(competition.name, national), {
    en: urls.competitionWinners("en", competition.slugs.en), es: urls.competitionWinners("es", competition.slugs.es),
  });
  return editions >= MIN_EDITIONS ? meta : { ...meta, robots: { index: false, follow: true } };
}

export default async function WinnersPage({ params }: Props) {
  const { lang, slug } = await params;
  if (!isLocale(lang)) notFound();
  const competition = await getCompetition(lang, slug);
  if (!competition) notFound();
  const { rows, editions } = tally(competition);
  if (editions === 0) notFound();
  const t = getDictionary(lang);
  const national = competition.teamKind === "national";
  const withRunnerUp = rows.reduce((n, r) => n + r.lost.length, 0);
  const years = (seasons: SeasonSummary[]) => seasons.length === 0 ? <span className="text-muted">–</span> : seasons.map((s, i) => (
    <span key={s.id}>{i > 0 && ", "}{s.hasDetail ? <Link href={urls.season(lang, competition.slug, s.slug)} className="hover:text-accent hover:underline">{s.label}</Link> : s.label}</span>
  ));

  return (
    <div>
      <PageHero locale={lang} banner={await getCompetitionBanner(competition.id, competition.slugs.en)} crumbs={[
        { name: t.common.home, href: urls.home(lang) },
        { name: t.nav.competitions, href: urls.competitions(lang) },
        { name: competition.name, href: urls.competition(lang, competition.slug) },
        { name: t.competition.titles, href: urls.competitionWinners(lang, competition.slug) },
      ]} title={t.edition.winnersTitle(competition.name, national)}
        badge={competition.logoUrl ? <CompetitionLogo url={competition.logoUrl} size={64} /> : <Initials name={competition.name} size="lg" />} />

      <section aria-labelledby="short-answer" className="card mb-6 max-w-3xl p-4">
        <h2 id="short-answer" className="text-xs font-semibold uppercase tracking-widest text-muted">{t.grades.answerTitle}</h2>
        <p className="mt-1.5 leading-relaxed">{lead(competition, rows, editions, lang)}</p>
        {competition.verified && (
          <p className="mt-2 text-xs text-muted">
            {competition.verified.url
              ? <a href={competition.verified.url} rel="noopener nofollow" className="underline-offset-2 hover:underline">{t.common.verifiedAgainst(competition.verified.source, formatDate(competition.verified.at, lang))}</a>
              : t.common.verifiedAgainst(competition.verified.source, formatDate(competition.verified.at, lang))}
          </p>
        )}
      </section>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-border text-xs text-muted">
            <tr>
              <th scope="col" className="px-2 py-1.5 text-left font-medium">{national ? t.table.team : t.table.club}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t.competition.titles}</th>
              <th scope="col" className="px-2 py-1.5 text-left font-medium">{t.edition.yearsWon}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t.edition.finalsLost}</th>
              <th scope="col" className="hidden px-2 py-1.5 text-left font-medium md:table-cell">{t.edition.yearsLost}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.team.id} className="border-b border-border align-top last:border-0">
                <th scope="row" className="px-2 py-2 text-left font-medium"><TeamLink team={r.team} locale={lang} /></th>
                <td className="px-2 py-2 text-right font-mono text-base font-semibold tabular-nums">{r.won.length}</td>
                <td className="min-w-[7.5rem] px-2 py-2 font-mono text-xs leading-relaxed tabular-nums">{years(r.won)}</td>
                <td className="px-2 py-2 text-right font-mono tabular-nums text-muted">{r.lost.length}</td>
                <td className="hidden min-w-[10rem] px-2 py-2 font-mono text-xs leading-relaxed tabular-nums text-muted md:table-cell">{years(r.lost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">{t.edition.notAwardedNote} {withRunnerUp < editions && `${t.edition.runnerUpPartial(withRunnerUp, editions)} `}<Link href={urls.competition(lang, competition.slug)} className="text-accent hover:underline">{competition.name} →</Link></p>
    </div>
  );
}
