import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdSlot } from "@/components/AdSlot";
import { CompareShell } from "@/components/CompareShell";
import { HeadToHeadPanel } from "@/components/HeadToHeadPanel";
import { ScoreRing } from "@/components/Grades";
import { PersonBadge, TeamBadge } from "@/components/TeamLink";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { getComparison, getEntitySlugs, type CompareRow, type H2HMatch } from "@/lib/data/compare";
import { headline as headlineOf, keyDifferences, rowWinners } from "@/lib/compare-summary";
import { getRanking } from "@/lib/data/grades";
import { getNationalFlags, getTeamCrests } from "@/lib/data/shared";
import { formatDate, formatNumber } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";
import { FEATURED_COMPARISONS } from "@/lib/featured";
import { TYPE_SEGMENTS, urls, type TypeSegment } from "@/lib/urls";

type Props = PageProps<"/[lang]/compare/[type]/[matchup]">;

/** The top two clubs are compared ahead of time (which also lets the build check this route); the rest on first visit. */
export async function generateStaticParams() {
  const top = (await getRanking("en", "club", "overall", null, 2))?.rows ?? [];
  const matchup = top.length === 2 ? `${top[0].slug}-vs-${top[1].slug}` : "-";
  return locales.map((lang) => ({ lang, type: "clubs", matchup }));
}

async function load(params: Props["params"]) {
  const { lang, type, matchup } = await params;
  if (!isLocale(lang) || !(type in TYPE_SEGMENTS)) return null;
  const slugs = [...new Set(matchup.split("-vs-").filter(Boolean))];
  // One name on its own is a comparison waiting for its second side (the Compare button on a profile leads here).
  if (slugs.length < 1 || slugs.length > 4) return null;
  const comparison = await getComparison(lang, TYPE_SEGMENTS[type as TypeSegment], slugs);
  return comparison ? { lang, segment: type as TypeSegment, comparison } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load(params);
  if (!data) return {};
  const { lang, segment, comparison } = data;
  const t = getDictionary(lang);
  const names = comparison.entities.map((e) => e.name).join(` ${t.grades.vs} `);
  const slugs = comparison.entities.map((e) => e.slug);
  if (comparison.entities.length < 2) return { title: `${t.grades.compare} · ${names}`, robots: { index: false, follow: true } };
  // The description leads with the answer itself, so a search result or a shared link already says something.
  const head = comparison.grades.find((g) => g.isOverall);
  const [first, second] = comparison.entities;
  const top = comparison.entities.length === 2 ? headlineOf(head) : null;
  const one = (v: number) => v.toFixed(1);
  // Level is judged on the grades as printed, so the description never says "ahead" over two equal numbers.
  const lead = head && top
    ? (top.leader === null ? t.grades.answerLevel(first.name, second.name, one(top.values[0]), head.label) : top.leader === 0 ? t.grades.answerAhead(first.name, one(top.values[0]), second.name, one(top.values[1]), head.label) : t.grades.answerAhead(second.name, one(top.values[1]), first.name, one(top.values[0]), head.label))
    : null;
  // Addresses use each language's own names, so the pair is matched and linked through the same entities in both.
  const type = TYPE_SEGMENTS[segment];
  const bySlug = await getEntitySlugs(type, comparison.entities);
  const slugOf = (l: "en" | "es", id: number) => bySlug.get(id)![l];
  // Only the hand-picked match-ups are offered to search engines, each at one address: the reversed order points
  // to the curated one, and any other pair (there are millions) stays out of the index but is still followed.
  const enSlugs = comparison.entities.map((e) => slugOf("en", e.id));
  const curated = comparison.entities.length === 2 && enSlugs[0] !== enSlugs[1] ? FEATURED_COMPARISONS.find((f) => f.type === type && f.slugs.includes(enSlugs[0]) && f.slugs.includes(enSlugs[1])) : undefined;
  const order = curated ? curated.slugs.map((slug) => comparison.entities[enSlugs.indexOf(slug)].id) : comparison.entities.map((e) => e.id);
  const meta = pageMetadata(lang, names, lead ? `${lead} ${t.grades.compareDescription(names)}`.slice(0, 300) : t.grades.compareDescription(names), { en: urls.compare("en", segment, order.map((id) => slugOf("en", id))), es: urls.compare("es", segment, order.map((id) => slugOf("es", id))) }, false);
  return curated ? meta : { ...meta, robots: { index: false, follow: true } };
}

export default async function MatchupPage({ params }: Props) {
  const data = await load(params);
  if (!data) notFound();
  const { lang, segment, comparison } = data;
  const t = getDictionary(lang);
  const n = comparison.entities.length;
  const show = (v: string | number | null) => (v === null ? "–" : typeof v === "number" ? (Number.isInteger(v) && v < 3000 && v > 1800 ? String(v) : formatNumber(v, lang)) : v);

  // A bar under each number shows its size against the best in the row.
  const scale = (row: CompareRow) => (row.isGrade ? 10 : Math.max(0, ...row.values.map((v) => (typeof v === "number" ? v : 0))));
  const section = (id: string, title: string, rows: CompareRow[], note?: string) => rows.length === 0 ? null : (
    <tbody>
      <tr className="border-y border-border bg-surface-2">
        <th id={id} tabIndex={-1} scope="colgroup" colSpan={n + 1} className="sticky left-0 scroll-mt-32 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-widest text-muted">
          {title}{note && <span className="mt-0.5 block text-[11px] font-normal normal-case tracking-normal">{note}</span>}
        </th>
      </tr>
      {rows.map((row) => {
        const best = rowWinners(row);
        const max = scale(row);
        const bars = Boolean(row.better) && max > 0 && !(row.isGrade && row.isOverall);
        return (
          <tr key={row.label} className="border-b border-border last:border-0">
            <th scope="row" className="sticky left-0 z-10 w-28 bg-surface px-3 py-2.5 text-left text-xs font-medium text-muted shadow-[1px_0_0_var(--border)] sm:w-52 sm:text-sm">{row.display ?? row.label}{row.scope && <span className="mt-0.5 block text-[10px] font-normal leading-snug sm:text-[11px]">{row.scope}</span>}{row.source && <span className="mt-0.5 block text-[10px] font-normal italic leading-snug sm:text-[11px]">{row.source}</span>}{row.unequal && row.group !== "recent" && <span className="mt-0.5 block text-[10px] font-normal leading-snug text-amber-700 dark:text-amber-400 sm:text-[11px]">{t.compareRows.unequalSample}</span>}</th>
            {row.values.map((v, i) => (
              <td key={i} className="px-3 py-2.5 text-center align-middle" title={best.has(i) ? t.grades.best : undefined}>
                {row.isGrade && row.isOverall ? <span className="inline-flex"><ScoreRing value={typeof v === "number" ? v : null} labels={comparison.labels} /></span>
                  : <span className={`${typeof v === "number" ? "font-mono tabular-nums" : ""} ${best.has(i) ? "text-base font-bold text-accent" : row.better ? "text-muted" : ""}`}>{row.isGrade ? (typeof v === "number" ? v.toFixed(1) : "–") : show(v)}</span>}
                {row.evidence?.[i] && <Link href={row.evidence[i]!.href} className="mt-0.5 block text-[10px] font-normal text-accent underline-offset-2 hover:underline sm:text-[11px]">{row.evidence[i]!.label}</Link>}
                {bars && (
                  <span aria-hidden="true" className="mx-auto mt-1.5 block h-1.5 w-full max-w-[11rem] overflow-hidden rounded-full bg-surface-2">
                    <span className={`block h-full rounded-full ${best.has(i) ? "bg-accent" : "bg-muted/40"}`} style={{ width: `${typeof v === "number" ? Math.max(3, Math.round((100 * v) / max)) : 0}%` }} />
                  </span>
                )}
              </td>
            ))}
          </tr>
        );
      })}
    </tbody>
  );
  const facts = (group: string) => comparison.facts.filter((f) => (f.group ?? "profile") === group);

  if (n === 1) {
    const only = comparison.entities[0];
    // Suggest opponents: the best-graded of the same kind.
    const top = ((await getRanking(lang, comparison.type, "overall", null, 9))?.rows ?? []).filter((r) => r.slug !== only.slug).slice(0, 8);
    return (
      <CompareShell locale={lang} segment={segment} picked={[{ name: only.name, slug: only.slug }]} banners={[only.banner]}>
        <p className="card mt-4 p-4 text-sm">{t.grades.compareAddOne(only.name)}</p>
        {top.length > 0 && (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {top.map((r) => (
              <li key={r.slug}>
                <Link href={urls.compare(lang, segment, [only.slug, r.slug])} className="card block px-4 py-3 text-sm font-medium hover:shadow-md">
                  {only.name} <span className="font-normal text-muted">{t.grades.vs}</span> {r.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CompareShell>
    );
  }

  const h2h = comparison.headToHead;
  const [crests, flags] = h2h?.played ? await Promise.all([getTeamCrests(), getNationalFlags()]) : [{} as Record<number, string>, {} as Record<number, string>];
  const row = (m: H2HMatch) => {
    const badge = (team: { id: number; kind: "club" | "national" }) => (crests[team.id] ? { src: crests[team.id], flag: false } : team.kind === "national" && flags[team.id] ? { src: `/flags/${flags[team.id]}.svg`, flag: true } : null);
    return {
      id: m.id, dateLabel: formatDate(m.date, lang), year: Number(m.date.slice(0, 4)), competition: m.competition, competitionKey: m.competitionSlug, season: m.season,
      seasonHref: urls.season(lang, m.competitionSlug, m.seasonSlug), home: m.home, away: m.away, homeBadge: badge(m.homeTeam), awayBadge: badge(m.awayTeam),
      homeScore: m.homeScore, awayScore: m.awayScore, homeSide: m.homeSide, winner: m.winner, shootout: m.shootout,
      scored: m.scored, hasScorers: m.hasScorers, competitionHref: urls.competition(lang, m.competitionSlug),
    };
  };
  // The answer in a few sentences: the headline grade, the two or three differences that matter, and the
  // record between them on its own terms. The same rules mark the best value in each row of the table.
  const overallRow = comparison.grades.find((g) => g.isOverall);
  const top = n === 2 ? headlineOf(overallRow) : null;
  const [nameA, nameB] = [comparison.entities[0]?.name ?? "", comparison.entities[1]?.name ?? ""];
  const r = t.compareRows;
  const factOrder = comparison.type === "player" ? [r.ballonDor, r.seniorTrophies, r.totalTrophies] : comparison.type === "manager" ? [r.totalTrophies, t.person.winPct] : comparison.type === "club" ? [r.totalTrophies, r.clTitles, r.leagueTitles] : [r.worldCups, r.continentalTitles];
  const one = (v: number) => v.toFixed(1);
  const kind = h2h?.viaTeams ? (comparison.type === "player" ? "player" as const : "manager" as const) : "teams" as const;
  // The competitions the record covers go in the sentence itself, so it can be quoted without the table.
  const scopeOf = (matches: H2HMatch[]) => {
    const count = new Map<string, number>();
    for (const m of matches) count.set(m.competition, (count.get(m.competition) ?? 0) + 1);
    // Each with its number of matches: one cup final on record must not read as the whole cup history.
    const names = [...count].sort((x, y) => y[1] - x[1]).map(([name, matches]) => `${name} ${matches}`);
    return names.length > 3 ? `${names.slice(0, 3).join(", ")} ${t.grades.answerScopeMore(names.length - 3)}` : names.join(", ");
  };
  const answer = overallRow && top ? [
    top.leader === null ? t.grades.answerLevel(nameA, nameB, one(top.values[0]), overallRow.label) : top.leader === 0 ? t.grades.answerAhead(nameA, one(top.values[0]), nameB, one(top.values[1]), overallRow.label) : t.grades.answerAhead(nameB, one(top.values[1]), nameA, one(top.values[0]), overallRow.label),
    ...keyDifferences(comparison.grades, comparison.facts, factOrder).map((d) => d.isGrade
      ? t.grades.answerDiff(d.leader === 0 ? nameA : nameB, d.label, one(d.values[d.leader]), one(d.values[1 - d.leader]))
      : t.grades.answerFact(d.label, nameA, show(d.values[0]), nameB, show(d.values[1]))),
    h2h && h2h.played > 0 ? t.grades.answerH2h(h2h.played, nameA, h2h.wins[0], h2h.draws, nameB, h2h.wins[1], kind, scopeOf(h2h.matches)) : "",
  ].filter(Boolean).join(" ") : null;

  // What the headline numbers include, with the way to the list behind each: the same rows the table shows.
  const factRow = (label: string) => comparison.facts.find((f) => f.label === label && f.values.every((v) => v !== null));
  const pairOf = (label: string) => { const f = factRow(label); return f ? (f.values.map(show) as [string, string]) : null; };
  const sideLinks = (label: string) => (factRow(label)?.evidence ?? []).flatMap((e, i) => (e ? [{ href: e.href, label: `${comparison.entities[i].name}: ${e.label.toLowerCase()}` }] : []));
  const ge = t.grades.evidence;
  const person = comparison.type === "player" || comparison.type === "manager";
  const total = pairOf(r.totalTrophies), senior = pairOf(r.seniorTrophies), wc = pairOf(r.worldCups);
  const allGoals = pairOf(r.allGoals), clubGoals = pairOf(r.clubGoals), intlGoals = pairOf(r.intlGoals), leagueGoals = pairOf(r.leagueGoals);
  const evidence: { key: string; text: string; links: { href: string; label: string }[] }[] = n !== 2 ? [] : [
    person && total ? { key: "trophies", text: ge.trophiesPeople(nameA, (senior ?? total)[0], nameB, (senior ?? total)[1], senior ? total : null), links: sideLinks(r.totalTrophies) } : null,
    comparison.type === "club" && total ? { key: "trophies", text: ge.trophiesClubs(nameA, total[0], nameB, total[1]), links: sideLinks(r.totalTrophies) } : null,
    comparison.type === "national_team" && wc ? { key: "trophies", text: ge.trophiesNational(nameA, wc[0], nameB, wc[1]), links: sideLinks(r.worldCups).slice(0, 1).map((l) => ({ href: l.href, label: factRow(r.worldCups)!.evidence![0]!.label })) } : null,
    comparison.type === "player" && allGoals && clubGoals && intlGoals ? { key: "goals", text: ge.goals(nameA, nameB, allGoals, clubGoals, intlGoals, leagueGoals), links: sideLinks(r.allGoals) }
      : comparison.type === "player" && leagueGoals ? { key: "goals", text: ge.goalsLeagueOnly(nameA, leagueGoals[0], nameB, leagueGoals[1]), links: sideLinks(r.leagueGoals) } : null,
    h2h && h2h.played > 0 ? { key: "meetings", text: ge.meetings(kind, h2h.played, h2h.uncertain.length), links: [{ href: "#head-to-head", label: ge.meetingsLink }, { href: urls.coverage(lang), label: t.common.coverageTitle }] } : null,
  ].filter((x): x is { key: string; text: string; links: { href: string; label: string }[] } => x !== null);
  // Jump links, only to sections that are on the page.
  const jumps = [
    { href: "#grades", label: t.grades.jump.grades, on: comparison.grades.length > 0 }, { href: "#honours", label: t.grades.jump.honours, on: facts("honours").length > 0 },
    { href: "#goals", label: t.grades.jump.goals, on: facts("output").length > 0 || facts("recent").length > 0 }, { href: "#profile", label: t.grades.jump.profile, on: facts("profile").length > 0 },
    { href: "#head-to-head", label: t.grades.jump.meetings, on: Boolean(h2h) }, { href: "#rests-on", label: t.grades.jump.sources, on: true },
  ].filter((j) => j.on);

  return (
    <CompareShell locale={lang} segment={segment} picked={comparison.entities.map(({ name, slug }) => ({ name, slug }))} banners={comparison.entities.map((e) => e.banner)}>
      {/* The short answer, in words, with the way to the evidence. Only for two-way comparisons. */}
      {n === 2 && answer && (
        <section aria-labelledby="short-answer" className="card mt-4 p-4">
          <h2 id="short-answer" className="text-xs font-semibold uppercase tracking-widest text-muted">{t.grades.answerTitle}</h2>
          <p className="mt-1.5 text-sm leading-relaxed sm:text-base">{answer}</p>
          {evidence.length > 0 && (
            <div className="mt-3 border-t border-border pt-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-widest text-muted">{ge.title}</h3>
              <ul className="mt-1.5 space-y-1.5 text-xs leading-relaxed text-muted">
                {evidence.map((e) => (
                  <li key={e.key} data-evidence={e.key}>{e.text}{" "}
                    {e.links.map((l, i) => <span key={l.href}>{i > 0 && " · "}{l.href.startsWith("#") ? <a href={l.href} className="whitespace-nowrap text-accent underline-offset-2 hover:underline">{l.label}</a> : <Link href={l.href} className="text-accent underline-offset-2 hover:underline">{l.label}</Link>}</span>)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-2 text-xs text-muted">
            {t.grades.answerSources}{" "}
            <Link href={urls.howWeGrade(lang)} className="text-accent hover:underline">{t.nav.howWeGrade}</Link> · <Link href={urls.coverage(lang)} className="text-accent hover:underline">{t.common.coverageTitle}</Link>
          </p>
        </section>
      )}
      {/* Straight to the part a reader came for. The links wrap, so nothing scrolls sideways on a phone. */}
      {n === 2 && (
        <nav aria-label={t.grades.jump.label} className="mt-3 flex flex-wrap items-center gap-1.5 text-xs" data-jump>
          <span className="mr-0.5 font-semibold uppercase tracking-widest text-muted">{t.grades.jump.label}</span>
          {jumps.map((j) => <a key={j.href} href={j.href} className="rounded-full border border-border bg-surface px-3 py-1.5 font-medium hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">{j.label}</a>)}
        </nav>
      )}
      <div className="my-5"><AdSlot placement="leaderboard" locale={lang} /></div>
      {/* On a phone the label column stays pinned and the entity columns scroll sideways; on desktop all fit. */}
      <div className="card overflow-x-auto">
        <table className="w-full border-collapse text-sm" style={{ minWidth: `${7 + n * 7.5}rem` }}>
          <thead className="border-b border-border">
            <tr>
              <td className="sticky left-0 z-10 bg-surface shadow-[1px_0_0_var(--border)] first:rounded-tl-2xl" />
              {comparison.entities.map((e) => (
                <th key={e.slug} scope="col" className="px-3 pb-4 pt-5 text-center align-bottom">
                  <span className="mb-1.5 flex h-16 items-center justify-center">
                    {comparison.type === "club" || comparison.type === "national_team"
                      ? <TeamBadge team={{ id: e.id, name: e.name, kind: comparison.type === "club" ? "club" : "national" }} size="lg" />
                      : <PersonBadge name={e.name} photo={e.photo} />}
                  </span>
                  <Link href={urls.entity(lang, comparison.type, e.slug)} className="display block text-lg leading-tight hover:underline sm:text-2xl">{e.name}</Link>
                  {e.subtitle && <span className="block text-xs font-normal text-muted">{e.subtitle}</span>}
                </th>
              ))}
            </tr>
          </thead>
          {section("grades", t.grades.overall, comparison.grades)}
          {section("honours", t.compareRows.sectionHonours, facts("honours"), comparison.type === "player" || comparison.type === "manager" ? t.compareRows.honoursNote : undefined)}
          {section("goals", t.compareRows.sectionOutput, facts("output"), t.compareRows.outputNote)}
          {section("recent", t.compareRows.sectionRecent, facts("recent"), `${t.compareRows.recentNote}${facts("recent").some((x) => x.unequal) ? ` ${t.compareRows.recentUnequal}` : ""}`)}
          {section("profile", t.compareRows.sectionProfile, facts("profile"))}
        </table>
      </div>
      <p className="mt-2 text-xs text-muted"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-accent/30 align-middle" /> {t.grades.best}. <Link href={urls.howWeGrade(lang)} className="text-accent hover:underline">{t.nav.howWeGrade} →</Link></p>
      <p className="mt-3"><Link href={`${urls.lists(lang, segment)}?items=${comparison.entities.map((e) => e.slug).join(".")}`} className="inline-flex items-center gap-2 rounded-full border border-accent px-4 py-2 text-sm font-semibold text-accent hover:bg-accent hover:text-on-accent">{t.lists.fromComparison} <span aria-hidden="true">→</span></Link></p>
      {h2h && (
        <section className="mt-8" aria-labelledby="head-to-head">
          <h2 id="head-to-head" tabIndex={-1} className="display mb-1 scroll-mt-32 text-2xl">{comparison.type === "player" && !h2h.verified ? t.compareRows.sectionTeamsMeetings : t.compareRows.sectionH2h}</h2>
          <p className="mb-3 max-w-3xl text-xs leading-relaxed text-muted" data-h2h-verified={h2h.verified ? h2h.verified.listed : undefined}>{h2h.verified ? <>{t.compareRows.h2hVerifiedNote(h2h.verified.listed, h2h.played, formatDate(h2h.verified.checked, lang))} <a href={h2h.verified.source.url} rel="noopener" className="text-accent underline underline-offset-2">{h2h.verified.source.name}</a></> : comparison.type === "player" ? t.compareRows.h2hPeopleNote : comparison.type === "manager" ? t.compareRows.h2hManagersNote : comparison.type === "national_team" ? t.compareRows.h2hNationalNote : t.compareRows.h2hNote}</p>
          {h2h.played === 0 && h2h.uncertain.length === 0 ? (
            <p className="card p-4 text-sm text-muted">{t.compareRows.h2hNone}</p>
          ) : (
            <HeadToHeadPanel names={[comparison.entities[0].name, comparison.entities[1].name]} labels={t.compareRows.h2hPanel}
              teams={h2h.viaTeams ? (comparison.type === "player" ? "player" : "manager") : null} rows={h2h.matches.map(row)} uncertain={h2h.uncertain.map(row)} />
          )}
        </section>
      )}

      <section className="card mt-5 p-4 text-sm" aria-labelledby="rests-on">
        <h2 id="rests-on" tabIndex={-1} className="mb-2 scroll-mt-32 text-base font-bold tracking-tight">{t.grades.restsOnTitle}</h2>
        <ul className="list-disc space-y-1 pl-5 leading-relaxed text-muted">
          {t.grades.restsOn[comparison.type].map((line) => <li key={line}>{line}</li>)}
        </ul>
        <p className="mt-3"><Link href={urls.coverage(lang)} className="font-medium text-accent hover:underline">{t.grades.restsOnCoverage} →</Link></p>
      </section>
    </CompareShell>
  );
}
