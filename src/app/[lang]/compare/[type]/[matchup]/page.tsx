import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdSlot } from "@/components/AdSlot";
import { CompareShell } from "@/components/CompareShell";
import { ScoreRing } from "@/components/Grades";
import { PersonBadge, TeamBadge } from "@/components/TeamLink";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { getComparison, type CompareRow } from "@/lib/data/compare";
import { getRanking } from "@/lib/data/grades";
import { formatDate, formatNumber } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";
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
  return pageMetadata(lang, names, t.grades.compareDescription(names), { en: urls.compare("en", segment, slugs), es: urls.compare("es", segment, slugs) });
}

/** Indexes of the winning value(s) in a row, or none when the row is not a contest. */
function winners(row: CompareRow): Set<number> {
  const nums = row.values.map((v) => (typeof v === "number" ? v : null));
  const present = nums.filter((v): v is number => v !== null);
  if (!row.better || present.length < 2 || new Set(present).size === 1) return new Set();
  const best = row.better === "high" ? Math.max(...present) : Math.min(...present);
  return new Set(nums.flatMap((v, i) => (v === best ? [i] : [])));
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
  const section = (title: string, rows: CompareRow[], note?: string) => rows.length === 0 ? null : (
    <tbody>
      <tr className="border-y border-border bg-surface-2">
        <th scope="colgroup" colSpan={n + 1} className="sticky left-0 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-widest text-muted">
          {title}{note && <span className="mt-0.5 block text-[11px] font-normal normal-case tracking-normal">{note}</span>}
        </th>
      </tr>
      {rows.map((row) => {
        const best = winners(row);
        const max = scale(row);
        const bars = Boolean(row.better) && max > 0 && !(row.isGrade && row.isOverall);
        return (
          <tr key={row.label} className="border-b border-border last:border-0">
            <th scope="row" className="sticky left-0 z-10 w-28 bg-surface px-3 py-2.5 text-left text-xs font-medium text-muted shadow-[1px_0_0_var(--border)] sm:w-52 sm:text-sm">{row.label}</th>
            {row.values.map((v, i) => (
              <td key={i} className="px-3 py-2.5 text-center align-middle" title={best.has(i) ? t.grades.best : undefined}>
                {row.isGrade && row.isOverall ? <span className="inline-flex"><ScoreRing value={typeof v === "number" ? v : null} labels={comparison.labels} /></span>
                  : <span className={`${typeof v === "number" ? "font-mono tabular-nums" : ""} ${best.has(i) ? "text-base font-bold text-accent" : row.better ? "text-muted" : ""}`}>{row.isGrade ? (typeof v === "number" ? v.toFixed(1) : "–") : show(v)}</span>}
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
  // How many contested rows each side leads (a tie counts for both).
  const contested = [...comparison.grades.filter((g) => g.isOverall), ...comparison.facts].filter((r) => winners(r).size > 0);
  const tally = comparison.entities.map((_, i) => contested.filter((r) => winners(r).has(i)).length);

  return (
    <CompareShell locale={lang} segment={segment} picked={comparison.entities.map(({ name, slug }) => ({ name, slug }))} banners={comparison.entities.map((e) => e.banner)}>
      {/* The count of rows each side leads, before the table and before the first ad. */}
      <div className="card mt-4 flex flex-wrap items-stretch gap-px overflow-hidden bg-border p-0 text-center">
        {comparison.entities.map((e, i) => (
          <div key={e.slug} className="min-w-[6rem] flex-1 bg-surface px-3 py-3">
            <p className="display text-3xl text-accent">{tally[i]}</p>
            <p className="truncate text-xs text-muted">{e.name}</p>
          </div>
        ))}
        <p className="w-full bg-surface px-3 py-2 text-xs text-muted">{t.grades.tallyNote(contested.length)}</p>
      </div>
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
          {section(t.grades.overall, comparison.grades)}
          {section(t.compareRows.sectionHonours, facts("honours"), comparison.type === "player" || comparison.type === "manager" ? t.compareRows.honoursNote : undefined)}
          {section(t.compareRows.sectionOutput, facts("output"), t.compareRows.outputNote)}
          {section(t.compareRows.sectionProfile, facts("profile"))}
        </table>
      </div>
      <p className="mt-2 text-xs text-muted"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-accent/30 align-middle" /> {t.grades.best}. <Link href={urls.howWeGrade(lang)} className="text-accent hover:underline">{t.nav.howWeGrade} →</Link></p>
      {h2h && (
        <section className="mt-8" aria-labelledby="head-to-head">
          <h2 id="head-to-head" className="display mb-1 text-2xl">{t.compareRows.sectionH2h}</h2>
          <p className="mb-3 max-w-3xl text-xs leading-relaxed text-muted">{h2h.viaTeams ? t.compareRows.h2hPeopleNote : t.compareRows.h2hNote}</p>
          {h2h.played === 0 ? (
            <p className="card p-4 text-sm text-muted">{t.compareRows.h2hNone}</p>
          ) : (
            <>
              <div className="card overflow-hidden">
                <div className="grid grid-cols-3 text-center">
                  {[{ label: comparison.entities[0].name, value: h2h.wins[0], lead: h2h.wins[0] > h2h.wins[1] }, { label: t.compareRows.h2hDraws, value: h2h.draws, lead: false }, { label: comparison.entities[1].name, value: h2h.wins[1], lead: h2h.wins[1] > h2h.wins[0] }].map((cell, i) => (
                    <div key={i} className="px-2 py-4">
                      <p className={`display text-4xl ${cell.lead ? "text-accent" : ""}`}>{cell.value}</p>
                      <p className="mt-1 truncate text-xs text-muted">{i === 1 ? cell.label : t.compareRows.h2hWins(cell.label)}</p>
                    </div>
                  ))}
                </div>
                {/* One bar split by share of results. */}
                <div className="flex h-2 w-full" aria-hidden="true">
                  <span className="bg-accent" style={{ width: `${(100 * h2h.wins[0]) / h2h.played}%` }} />
                  <span className="bg-muted/40" style={{ width: `${(100 * h2h.draws) / h2h.played}%` }} />
                  <span className="bg-foreground/70" style={{ width: `${(100 * h2h.wins[1]) / h2h.played}%` }} />
                </div>
                <dl className="grid grid-cols-3 border-t border-border text-center text-sm">
                  <div className="px-2 py-2.5"><dt className="text-xs text-muted">{t.compareRows.h2hGoals}</dt><dd className="font-mono font-semibold tabular-nums">{h2h.goals[0]}</dd></div>
                  <div className="px-2 py-2.5"><dt className="text-xs text-muted">{t.compareRows.h2hPlayed}</dt><dd className="font-mono font-semibold tabular-nums">{h2h.played}</dd></div>
                  <div className="px-2 py-2.5"><dt className="text-xs text-muted">{t.compareRows.h2hGoals}</dt><dd className="font-mono font-semibold tabular-nums">{h2h.goals[1]}</dd></div>
                </dl>
              </div>
              <h3 className="mb-2 mt-5 text-base font-bold tracking-tight">{t.compareRows.h2hAll(h2h.played)}</h3>
              {/* Every meeting, newest first. The list scrolls inside its own box so a long rivalry does not push the page down. */}
              <div className="card max-h-[32rem] overflow-auto">
                <table className="w-full border-collapse text-sm">
                  <thead className="sticky top-0 z-10 border-b border-border bg-surface text-xs text-muted">
                    <tr><th scope="col" className="px-3 py-2 text-left font-medium">{t.compareRows.h2hDate}</th><th scope="col" className="px-2 py-2 text-right font-medium">{t.compareRows.h2hHome}</th><th scope="col" className="px-1 py-2 text-center font-medium">{t.compareRows.h2hScore}</th><th scope="col" className="px-2 py-2 text-left font-medium">{t.compareRows.h2hAway}</th></tr>
                  </thead>
                  <tbody>
                    {h2h.matches.map((m) => {
                      const homeWon = m.winner === m.homeSide, awayWon = m.winner !== null && m.winner !== m.homeSide;
                      return (
                        <tr key={m.id} className="border-b border-border last:border-0">
                          <td className="px-3 py-2 align-top"><span className="block whitespace-nowrap font-mono text-xs tabular-nums">{formatDate(m.date, lang)}</span><span className="block max-w-[9rem] truncate text-[11px] text-muted sm:max-w-none">{m.competition} {m.season}</span></td>
                          <td className={`px-2 py-2 text-right ${homeWon ? "font-semibold" : "text-muted"}`}><span className="inline-flex items-center justify-end gap-1.5">{m.home}<TeamBadge team={{ id: m.homeTeam.id, name: m.home, kind: m.homeTeam.kind }} size="sm" /></span></td>
                          <td className="whitespace-nowrap px-1 py-2 text-center font-mono font-semibold tabular-nums">{m.homeScore}–{m.awayScore}</td>
                          <td className={`px-2 py-2 text-left ${awayWon ? "font-semibold" : "text-muted"}`}><span className="inline-flex items-center gap-1.5"><TeamBadge team={{ id: m.awayTeam.id, name: m.away, kind: m.awayTeam.kind }} size="sm" />{m.away}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      <section className="card mt-5 p-4 text-sm" aria-labelledby="rests-on">
        <h2 id="rests-on" className="mb-2 text-base font-bold tracking-tight">{t.grades.restsOnTitle}</h2>
        <ul className="list-disc space-y-1 pl-5 leading-relaxed text-muted">
          {t.grades.restsOn[comparison.type].map((line) => <li key={line}>{line}</li>)}
        </ul>
        <p className="mt-3"><Link href={urls.coverage(lang)} className="font-medium text-accent hover:underline">{t.grades.restsOnCoverage} →</Link></p>
      </section>
    </CompareShell>
  );
}
