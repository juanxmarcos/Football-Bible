import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdSlot } from "@/components/AdSlot";
import { PageHero } from "@/components/PageHero";
import { getDefaultBanner } from "@/lib/data/shared";
import { ScoreRing } from "@/components/Grades";
import { TeamBadge } from "@/components/TeamLink";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { ERAS, getRanking, playerFilterSlot, type PlayerFilter } from "@/lib/data/grades";
import { pageMetadata } from "@/lib/seo";
import { TYPE_SEGMENTS, urls, type TypeSegment } from "@/lib/urls";

type Props = PageProps<"/[lang]/rankings/[type]/[[...filters]]">;

/** The four overall tables are built ahead of time; category and competition views on first visit. */
export async function generateStaticParams() {
  return locales.flatMap((lang) => Object.keys(TYPE_SEGMENTS).map((type) => ({ lang, type, filters: [] as string[] })));
}

async function load(params: Props["params"]) {
  const { lang, type, filters = [] } = await params;
  if (!isLocale(lang) || !(type in TYPE_SEGMENTS) || filters.length > 2) return null;
  const entityType = TYPE_SEGMENTS[type as TypeSegment];
  const ranking = await getRanking(lang, entityType, filters[0] ?? "overall", filters[1] ?? null);
  if (!ranking || (filters[1] && !ranking.competition)) return null;
  return { lang, type: type as TypeSegment, entityType, ranking };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load(params);
  if (!data) return {};
  const { lang, type, entityType, ranking } = data;
  const t = getDictionary(lang);
  const category = ranking.categories.find((c) => c.key === ranking.sortKey)!;
  const competition = ranking.competitions.find((c) => c.slug === ranking.competition);
  const title = `${t.grades.rankings} · ${t.grades.types[entityType]}${category.isOverall ? "" : ` · ${category.name}`}${competition ? ` · ${competition.name}` : ""}`;
  // Competition slugs differ per language only for display; the filter uses the default slug in both.
  const meta = pageMetadata(lang, title, t.grades.rankingDescription(t.grades.types[entityType], category.name), {
    en: urls.rankings("en", type, ranking.sortKey, ranking.competition), es: urls.rankings("es", type, ranking.sortKey, ranking.competition),
  });
  // A table narrowed by status, position or generation is a view of the full ranking, not a page of its own.
  const pf = ranking.playerFilter;
  return pf && (pf.status || pf.position || pf.era) ? { ...meta, robots: { index: false, follow: true } } : meta;
}

export default async function RankingsPage({ params }: Props) {
  const data = await load(params);
  if (!data) notFound();
  const { lang, type, entityType, ranking } = data;
  const t = getDictionary(lang);
  const sortCat = ranking.categories.find((c) => c.key === ranking.sortKey)!;
  const isTeam = entityType === "club" || entityType === "national_team";
  const columns = [...ranking.categories.filter((c) => c.isOverall), ...ranking.categories.filter((c) => !c.isOverall)];
  const pf = ranking.playerFilter;
  const filtered = Boolean(pf && (pf.status || pf.position || pf.era));
  const playerHref = (f: PlayerFilter) => urls.rankings(lang, type, ranking.sortKey, playerFilterSlot(f));
  // On phones each filter is one line that scrolls sideways: wrapped rows changed height when the font arrived and pushed the table down.
  const row = "-mx-4 w-screen max-w-[100vw] flex items-center gap-1.5 overflow-x-auto whitespace-nowrap px-4 [scrollbar-width:none] sm:mx-0 sm:w-auto sm:max-w-none sm:flex-wrap sm:overflow-visible sm:whitespace-normal sm:px-0";
  const pill = (active: boolean) => `inline-block shrink-0 rounded-full px-3 py-1.5 text-sm font-medium ${active ? "bg-ink text-on-ink max-sm:order-first" : "bg-surface-2 text-muted hover:text-foreground"}`;

  return (
    <div>
      <PageHero locale={lang} banner={getDefaultBanner(`rankings-${type}`)} crumbs={[{ name: t.common.home, href: urls.home(lang) }, { name: t.grades.rankings, href: urls.rankings(lang) }, { name: t.grades.types[entityType], href: urls.rankings(lang, type) }]} title={`${t.grades.rankings}: ${t.grades.types[entityType]}`} subtitle={t.grades.rankedOn(sortCat.name, ranking.rows.length)} />

      <nav aria-label={t.grades.rankings} className="-mx-4 flex gap-1.5 overflow-x-auto whitespace-nowrap px-4 [scrollbar-width:none]">
        {(Object.keys(TYPE_SEGMENTS) as TypeSegment[]).map((seg) => (
          <Link key={seg} href={urls.rankings(lang, seg)} aria-current={seg === type ? "page" : undefined} className={pill(seg === type)}>{t.grades.types[TYPE_SEGMENTS[seg]]}</Link>
        ))}
      </nav>

      <div className="mt-4 space-y-2">
        <div className={row}>
          <span className="mr-1 shrink-0 text-xs font-semibold uppercase tracking-widest text-muted max-sm:order-first">{t.grades.sortBy}</span>
          {columns.map((c) => (
            <Link key={c.key} href={urls.rankings(lang, type, c.key, ranking.competition)} aria-current={c.key === ranking.sortKey ? "true" : undefined} className={pill(c.key === ranking.sortKey)}>{c.name}</Link>
          ))}
        </div>
        <div className={row}>
          <span className="mr-1 shrink-0 text-xs font-semibold uppercase tracking-widest text-muted max-sm:order-first">{t.grades.competition}</span>
          <Link href={urls.rankings(lang, type, ranking.sortKey)} className={pill(ranking.competition === null || filtered)}>{t.grades.allCompetitions}</Link>
          {ranking.competitions.map((c) => (
            <Link key={c.slug} href={urls.rankings(lang, type, ranking.sortKey, c.slug)} aria-current={c.slug === ranking.competition ? "true" : undefined} className={pill(c.slug === ranking.competition)}>{c.name}</Link>
          ))}
        </div>
        {pf && (
          <>
            <div className={row}>
              <span className="mr-1 shrink-0 text-xs font-semibold uppercase tracking-widest text-muted max-sm:order-first">{t.person.status}</span>
              {([null, "active", "retired"] as const).map((v) => (
                <Link key={v ?? "any"} href={playerHref({ ...pf, status: v })} aria-current={pf.status === v ? "true" : undefined} className={pill(pf.status === v)}>{v ? t.person[v] : t.person.anyStatus}</Link>
              ))}
            </div>
            <div className={row}>
              <span className="mr-1 shrink-0 text-xs font-semibold uppercase tracking-widest text-muted max-sm:order-first">{t.person.position}</span>
              {([null, "GK", "DF", "MF", "FW"] as const).map((v) => (
                <Link key={v ?? "any"} href={playerHref({ ...pf, position: v })} aria-current={pf.position === v ? "true" : undefined} className={pill(pf.position === v)}>{v ? t.person.positionsPlural[v] : t.person.anyStatus}</Link>
              ))}
            </div>
            <div className={row}>
              <span className="mr-1 shrink-0 text-xs font-semibold uppercase tracking-widest text-muted max-sm:order-first">{t.person.generation}</span>
              {[null, ...Object.keys(ERAS)].map((v) => (
                <Link key={v ?? "any"} href={playerHref({ ...pf, era: v })} aria-current={pf.era === v ? "true" : undefined} className={pill(pf.era === v)}>{v ? t.person.eras[v as keyof typeof t.person.eras] : t.person.anyStatus}</Link>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="my-5"><AdSlot placement="leaderboard" locale={lang} /></div>

      {/* The way from our order to the reader's own: the builder opens with these ten, ready to be moved. */}
      {ranking.rows.length >= 3 && (
        <p className="mb-3">
          <Link href={`${urls.lists(lang, type)}?items=${ranking.rows.slice(0, 10).map((r) => r.slug).join(".")}`} className="inline-flex items-center gap-2 rounded-full border border-accent px-4 py-2 text-sm font-semibold text-accent hover:bg-accent hover:text-on-accent">
            {t.lists.fromRanking} <span aria-hidden="true">→</span>
          </Link>
        </p>
      )}
      {ranking.rows.length === 0 ? (
        <p className="card p-4 text-sm text-muted">{t.grades.noResults}</p>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-max border-collapse text-sm">
            <thead className="border-b border-border text-xs text-muted">
              <tr>
                <th scope="col" className="sticky left-0 z-10 w-9 bg-surface px-2 py-2 text-right font-medium first:rounded-tl-2xl">{t.grades.rank}</th>
                <th scope="col" className="sticky left-9 z-10 bg-surface px-2 py-2 text-left font-medium shadow-[1px_0_0_var(--border)]">{t.grades.types[entityType]}</th>
                {columns.map((c) => (
                  <th key={c.key} scope="col" className={`px-2 py-2 text-right font-medium ${c.key === ranking.sortKey ? "text-foreground" : c.isOverall ? "" : "hidden md:table-cell"}`}>
                    <Link href={urls.rankings(lang, type, c.key, ranking.competition)} className="hover:underline">{c.name}</Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ranking.rows.map((row) => (
                <tr key={row.id} className="border-b border-border last:border-0">
                  <td className="sticky left-0 z-10 w-9 bg-surface px-2 py-1.5 text-right font-mono tabular-nums text-muted" title={row.tied ? t.grades.sharedRank : undefined}>{row.rank}{row.tied && <span aria-hidden="true">=</span>}</td>
                  <th scope="row" className="sticky left-9 z-10 max-w-[11rem] bg-surface px-2 py-1.5 text-left shadow-[1px_0_0_var(--border)] sm:max-w-none">
                    <Link href={urls.entity(lang, entityType, row.slug)} className="block truncate font-medium hover:underline">{isTeam && <><TeamBadge team={{ id: row.id, name: row.name, kind: entityType === "club" ? "club" : "national" }} size="sm" />{" "}</>}{row.name}</Link>
                    <Link href={urls.compare(lang, type, [row.slug])} className="float-right ml-2 hidden text-[11px] font-normal text-muted underline-offset-2 hover:text-foreground hover:underline sm:inline">{t.grades.compareWith}</Link>
                    {(row.subtitle || row.retired !== undefined || row.managerStatus !== undefined) && <span className="block truncate text-xs font-normal text-muted">{[row.retired === undefined ? null : row.retired ? t.person.retired : t.person.active, row.managerStatus === undefined ? null : row.managerStatus === "active" ? t.person.active : row.managerStatus === "unattached" ? t.person.unattached : t.person.retired, row.subtitle].filter(Boolean).join(" · ")}</span>}
                  </th>
                  {columns.map((c) => (
                    <td key={c.key} className={`px-2 py-1.5 text-right ${c.key === ranking.sortKey ? "" : c.isOverall ? "" : "hidden md:table-cell"}`}>
                      {c.key === ranking.sortKey
                        ? <span className="inline-flex justify-end"><ScoreRing value={row.values[c.key] ?? null} labels={ranking.labels} size="sm" /></span>
                        : <span className="font-mono tabular-nums text-muted">{row.values[c.key]?.toFixed(1) ?? "–"}</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs text-muted">{sortCat.description} <Link href={urls.howWeGrade(lang)} className="text-accent hover:underline">{t.nav.howWeGrade} →</Link></p>
      {/* Who is in the table and what it is ranked on, with the way to check both. Under the table, so the ranking itself is the first thing on a phone. */}
      <p className="mt-2 max-w-3xl text-xs leading-relaxed text-muted">{t.grades.rankingEligibility[entityType]} {t.grades.tiePolicy} <Link href={urls.howWeGrade(lang)} className="text-accent hover:underline">{t.nav.howWeGrade}</Link> · <Link href={urls.lists(lang, type)} className="text-accent hover:underline">{t.lists.link}</Link> · <Link href={urls.coverage(lang)} className="text-accent hover:underline">{t.common.coverageTitle}</Link></p>
    </div>
  );
}
