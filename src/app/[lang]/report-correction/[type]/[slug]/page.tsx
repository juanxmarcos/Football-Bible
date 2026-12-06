import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHero } from "@/components/PageHero";
import { getDefaultBanner } from "@/lib/data/shared";
import { getDictionary, isLocale, locales, type Locale } from "@/lib/i18n";
import { urls } from "@/lib/urls";
import { submitCorrection } from "../../actions";

type Props = PageProps<"/[lang]/report-correction/[type]/[slug]">;
const TYPES = ["club", "national_team", "player", "manager", "competition", "season", "other"];

export async function generateStaticParams() {
  return locales.map((lang) => ({ lang, type: "other", slug: "site" }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  // A form about one entity is of no use in search results.
  return { title: getDictionary(lang).common.reportTitle, robots: { index: false, follow: false } };
}

/** The result of the last submission, read from the address; kept apart so the form itself can be prepared ahead. */
async function Result({ searchParams, locale }: { searchParams: Props["searchParams"]; locale: Locale }) {
  const t = getDictionary(locale);
  const sent = (await searchParams).sent;
  if (sent === "1") return <p role="status" className="card mb-4 border-accent p-3 text-sm">{t.common.reportThanks}</p>;
  if (sent === "0") return <p role="alert" className="card mb-4 p-3 text-sm">{t.common.reportFailed}</p>;
  return null;
}

export default async function ReportCorrectionPage({ params, searchParams }: Props) {
  const { lang, type, slug } = await params;
  if (!isLocale(lang) || !TYPES.includes(type)) notFound();
  const t = getDictionary(lang);
  const about = decodeURIComponent(slug);
  const input = "mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm";
  return (
    <div className="mx-auto max-w-2xl">
      <PageHero locale={lang} banner={getDefaultBanner("report")} crumbs={[{ name: t.common.home, href: urls.home(lang) }, { name: t.common.reportTitle, href: urls.reportCorrection(lang, type, about) }]}
        title={t.common.reportTitle} subtitle={t.common.reportIntro} />
      <Suspense fallback={null}><Result searchParams={searchParams} locale={lang} /></Suspense>
      <form action={submitCorrection} className="card space-y-4 p-4">
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="type" value={type} />
        <input type="hidden" name="slug" value={about} />
        {about !== "site" && <p className="text-sm"><span className="text-muted">{t.common.reportAbout}:</span> <span className="font-mono">{about}</span></p>}
        <label className="block text-sm font-medium">{t.common.reportFact}
          <input name="fact" required minLength={3} maxLength={300} placeholder={t.common.reportFactHint} className={input} />
        </label>
        <label className="block text-sm font-medium">{t.common.reportCorrection}
          <textarea name="correction" required minLength={3} maxLength={2000} rows={4} className={input} />
        </label>
        <label className="block text-sm font-medium">{t.common.reportSource}
          <input name="source" type="url" maxLength={500} placeholder="https://" className={input} />
        </label>
        {/* Not for people: left empty by readers, filled in by automated submissions. */}
        <label className="hidden" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
        <button type="submit" className="rounded-full bg-accent px-5 py-2 text-sm font-semibold text-on-accent">{t.common.reportSend}</button>
      </form>
    </div>
  );
}
