import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/PageHero";
import { getCoverage } from "@/lib/data/coverage";
import { getGradeRun } from "@/lib/data/grades";
import { getDefaultBanner } from "@/lib/data/shared";
import { formatDate, formatNumber } from "@/lib/format";
import { getDictionary, isLocale } from "@/lib/i18n";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

export async function generateMetadata({ params }: PageProps<"/[lang]/coverage">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  const t = getDictionary(lang);
  return pageMetadata(lang, t.common.coverageTitle, t.common.coverageIntro, { en: urls.coverage("en"), es: urls.coverage("es") });
}

/** What the site holds, competition by competition, with its sources and known limits. */
export default async function CoveragePage({ params }: PageProps<"/[lang]/coverage">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = getDictionary(lang);
  const [{ rows, totals }, run] = await Promise.all([getCoverage(lang), getGradeRun()]);
  const num = "px-2 py-1.5 text-right font-mono tabular-nums";
  // The three flagship comparisons, each with what it rests on and the way to that evidence.
  const comp = (key: string) => rows.find((r) => r.key === key);
  const link = (key: string) => { const c = comp(key); return c ? [{ name: c.name, href: urls.competition(lang, c.slug) }] : []; };
  const wc = comp("world-cup");
  const flagship = [
    { title: `Lionel Messi ${t.grades.vs} Cristiano Ronaldo`, href: urls.compare(lang, "players", ["lionel-messi", "cristiano-ronaldo"]), note: t.common.coverageFlagship.players,
      evidence: [{ name: t.compareRows.sectionTeamsMeetings, href: `${urls.compare(lang, "players", ["lionel-messi", "cristiano-ronaldo"])}#head-to-head` }, ...link("la-liga"), ...link("champions-league")] },
    { title: `Real Madrid ${t.grades.vs} Barcelona`, href: urls.compare(lang, "clubs", ["real-madrid", "barcelona"]), note: t.common.coverageFlagship.clubs,
      evidence: [{ name: t.compareRows.sectionH2h, href: `${urls.compare(lang, "clubs", ["real-madrid", "barcelona"])}#head-to-head` }, ...link("la-liga"), ...link("champions-league")] },
    ...(wc ? [{ title: `${wc.name}: 2022 ${t.grades.vs} 2026`, href: urls.editions(lang, wc.slug, "2022", "2026"), note: t.common.coverageFlagship.editions,
      evidence: [{ name: `${wc.name} 2022`, href: urls.season(lang, wc.slug, "2022") }, { name: `${wc.name} 2026`, href: urls.season(lang, wc.slug, "2026") }] }] : []),
  ];
  return (
    <div>
      <PageHero locale={lang} banner={getDefaultBanner("coverage")} crumbs={[{ name: t.common.home, href: urls.home(lang) }, { name: t.common.coverageTitle, href: urls.coverage(lang) }]}
        title={t.common.coverageTitle} subtitle={t.common.coverageIntro} />
      <p className="mb-4 text-sm text-muted">
        {formatNumber(totals.matches, lang)} {t.common.coverageMatches.toLowerCase()} · {formatNumber(totals.clubs, lang)} {t.nav.clubs.toLowerCase()} · {formatNumber(totals.people, lang)} {t.nav.players.toLowerCase()} / {t.nav.managers.toLowerCase()}
        {run?.dataCutoff && <> · {t.common.modelLine(run.modelVersion, formatDate(run.dataCutoff, lang))}</>}
      </p>
      <dl className="mb-4 grid gap-x-6 gap-y-1.5 text-xs text-muted sm:grid-cols-2">
        {t.common.coverageKey.map(([term, meaning]) => <div key={term}><dt className="inline font-semibold text-foreground">{term}: </dt><dd className="inline">{meaning}</dd></div>)}
      </dl>
      <section aria-labelledby="evidence-key" className="card mb-4 p-4">
        <h2 id="evidence-key" className="mb-2 text-sm font-bold tracking-tight">{t.common.coverageEvidenceTitle}</h2>
        <dl className="grid gap-x-6 gap-y-2 text-xs text-muted md:grid-cols-3">
          {t.common.coverageEvidence.map(([term, meaning]) => <div key={term}><dt className="font-semibold text-foreground">{term}</dt><dd className="mt-0.5 leading-relaxed">{meaning}</dd></div>)}
        </dl>
      </section>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-max border-collapse text-sm">
          <thead className="border-b border-border text-xs text-muted">
            <tr>
              <th scope="col" className="sticky left-0 z-10 bg-surface px-2 py-1.5 text-left font-medium shadow-[1px_0_0_var(--border)]">{t.common.coverageCompetition}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t.common.coverageYears}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t.common.coverageSeasons}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t.common.coverageFull}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t.common.coveragePartial}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t.common.coverageWinnersOnly}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t.common.coverageNone}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t.common.coverageNotAwarded}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t.common.coverageMatches}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t.common.coverageScorers}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t.common.coverageVerified}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.slug} className="border-b border-border last:border-0">
                <th scope="row" className="sticky left-0 z-10 max-w-[11rem] truncate bg-surface px-2 py-1.5 text-left font-medium shadow-[1px_0_0_var(--border)] sm:max-w-none"><Link href={urls.competition(lang, r.slug)} className="hover:underline">{r.name}</Link></th>
                <td className={`${num} text-muted`}>{r.firstYear !== null ? (r.firstYear === r.lastYear ? r.firstYear : `${r.firstYear}–${r.lastYear}`) : "–"}</td>
                <td className={num}>{r.seasons}</td>
                <td className={num}>{r.fullSeasons > 0 ? <>{r.fullSeasons}<span className="block text-[11px] font-normal text-muted">{r.firstFull === r.lastFull ? r.firstFull : `${r.firstFull}–${r.lastFull}`}</span></> : <span className="text-muted">–</span>}</td>
                <td className={num}>{r.partialSeasons > 0 ? r.partialSeasons : <span className="text-muted">–</span>}</td>
                <td className={num}>{r.winnersOnly > 0 ? r.winnersOnly : <span className="text-muted">–</span>}</td>
                <td className={num}>{r.noData > 0 ? r.noData : <span className="text-muted">–</span>}</td>
                <td className={num}>{r.notAwarded > 0 ? r.notAwarded : <span className="text-muted">–</span>}</td>
                <td className={num}>{r.matches > 0 ? formatNumber(r.matches, lang) : <span className="text-muted">–</span>}</td>
                <td className={num}>{r.scorerMatches > 0 ? <>{formatNumber(r.scorerMatches, lang)}<span className="block text-[11px] font-normal text-muted">{r.scorerFirst === r.scorerLast ? r.scorerFirst : `${r.scorerFirst}–${r.scorerLast}`}</span></> : <span className="text-muted">–</span>}</td>
                <td className={`${num} text-muted`}>{r.verified > 0 ? <Link href={urls.competitionWinners(lang, r.slug)} className="-my-1.5 inline-block min-w-8 px-1.5 py-1.5 underline decoration-dotted underline-offset-2 hover:text-foreground" aria-label={`${t.common.coverageWinnersLink}: ${r.name}`}>{r.verified}</Link> : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section aria-labelledby="flagship-evidence" className="mt-8">
        <h2 id="flagship-evidence" className="mb-2 text-xl font-bold tracking-tight">{t.common.coverageFlagshipTitle}</h2>
        <ul className="grid gap-3 md:grid-cols-3">
          {flagship.map((f) => (
            <li key={f.href} className="card p-4 text-sm">
              <Link href={f.href} className="font-semibold hover:underline">{f.title}</Link>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">{f.note}</p>
              <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">{f.evidence.map((e) => <Link key={e.href} href={e.href} className="text-accent hover:underline">{e.name} →</Link>)}</p>
            </li>
          ))}
        </ul>
      </section>
      <div className="mt-8 grid gap-8 md:grid-cols-2">
        <section>
          <h2 className="mb-2 text-xl font-bold tracking-tight">{t.common.coverageLimits}</h2>
          <ul className="card list-disc space-y-1.5 py-3 pl-8 pr-4 text-sm">{t.common.coverageLimitsList.map((line) => <li key={line}>{line}</li>)}</ul>
        </section>
        <section>
          <h2 className="mb-2 text-xl font-bold tracking-tight">{t.common.coverageSources}</h2>
          <ul className="card list-disc space-y-1.5 py-3 pl-8 pr-4 text-sm">{t.common.coverageSourceList.map((line) => <li key={line}>{line}</li>)}</ul>
          <p className="mt-3 text-sm"><Link href={urls.reportCorrection(lang)} className="text-accent hover:underline">{t.common.reportLink} →</Link></p>
        </section>
      </div>
    </div>
  );
}
