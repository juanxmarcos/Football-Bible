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
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t.common.coverageMatches}</th>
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
                <td className={num}>{r.matches > 0 ? formatNumber(r.matches, lang) : <span className="text-muted">–</span>}</td>
                <td className={`${num} text-muted`}>{r.verified > 0 ? r.verified : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
