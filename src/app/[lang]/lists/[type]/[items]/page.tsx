import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ScoreRing } from "@/components/Grades";
import { PageHero } from "@/components/PageHero";
import { CompareActions } from "@/components/SavedComparisons";
import { PersonBadge, TeamBadge } from "@/components/TeamLink";
import { getDictionary, isLocale } from "@/lib/i18n";
import { getGradeConfig } from "@/lib/data/grades";
import { getListEntries, LIST_MAX } from "@/lib/data/lists";
import { getDefaultBanner } from "@/lib/data/shared";
import { TYPE_SEGMENTS, urls, type TypeSegment } from "@/lib/urls";

type Props = PageProps<"/[lang]/lists/[type]/[items]">;

/** One example is built ahead of time; every other list is built on first visit, then cached. */
export function generateStaticParams() {
  return [{ lang: "en", type: "players", items: "lionel-messi.pele.diego-maradona" }];
}

async function load(params: Props["params"]) {
  const { lang, type, items } = await params;
  if (!isLocale(lang) || !(type in TYPE_SEGMENTS)) return null;
  const slugs = decodeURIComponent(items).split(".").filter((s) => /^[a-z0-9-]{1,80}$/.test(s));
  if (slugs.length < 3 || slugs.length > LIST_MAX) return null;
  const segment = type as TypeSegment;
  const entries = await getListEntries(lang, TYPE_SEGMENTS[segment], slugs);
  return entries.length >= 3 ? { lang, segment, entityType: TYPE_SEGMENTS[segment], entries } : null;
}

/** A reader's list is theirs, not ours: it is shareable but never offered to search engines. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load(params);
  if (!data) return {};
  const t = getDictionary(data.lang);
  const title = t.listsPage.sharedTitle(data.entries.length, t.grades.types[data.entityType]);
  const description = data.entries.map((e, i) => `${i + 1}. ${e.name}`).join(" · ").slice(0, 300);
  return { title, description, robots: { index: false, follow: true }, openGraph: { title, description, type: "website" } };
}

export default async function SharedListPage({ params }: Props) {
  const data = await load(params);
  if (!data) notFound();
  const { lang, segment, entityType, entries } = data;
  const t = getDictionary(lang);
  const kind = t.grades.types[entityType];
  const title = t.listsPage.sharedTitle(entries.length, kind);
  const path = urls.list(lang, segment, entries.map((e) => e.slug));
  const labels = (await getGradeConfig(lang)).labels;

  return (
    <div>
      <PageHero locale={lang} banner={getDefaultBanner(`lists-${segment}`)} crumbs={[{ name: t.common.home, href: urls.home(lang) }, { name: t.lists.title, href: urls.lists(lang, segment) }, { name: title, href: path }]}
        title={title} subtitle={t.lists.sharedNote} />
      <div className="max-w-2xl">
        <ol className="card divide-y divide-border">
          {entries.map((e, i) => (
            <li key={e.id} className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
              <span className="w-7 shrink-0 text-right font-mono text-lg font-bold tabular-nums text-muted">{i + 1}</span>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden">
                {e.kind ? <TeamBadge team={{ id: e.id, name: e.name, kind: e.kind }} size="md" /> : e.photo ? <PersonBadge name={e.name} photo={e.photo} size="sm" /> : <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full bg-surface-2 text-[11px] font-semibold uppercase text-muted">{e.name.charAt(0)}</span>}
              </span>
              <Link href={urls.entity(lang, entityType, e.slug)} className="min-w-0 flex-1 truncate font-semibold hover:underline">{e.name}</Link>
              <span className="shrink-0" title={t.lists.ourGrade}><ScoreRing value={e.grade} labels={labels} size="sm" /></span>
            </li>
          ))}
        </ol>
        <p className="mt-2 text-xs text-muted">{t.lists.gradeNote} <Link href={urls.howWeGrade(lang)} className="text-accent hover:underline">{t.nav.howWeGrade} →</Link></p>
        <CompareActions title={title} path={path} event="list" labels={{ share: t.grades.share, copied: t.grades.linkCopied, save: t.lists.keep, saved: t.grades.savedLabel }} />
        <div className="mt-6 flex flex-wrap gap-2 text-sm">
          <Link href={`${urls.lists(lang, segment)}?items=${entries.map((e) => e.slug).join(".")}`} className="rounded-full bg-accent px-4 py-2 font-semibold text-white">{t.lists.rework}</Link>
          <Link href={urls.lists(lang, segment)} className="rounded-full border border-border bg-surface px-4 py-2 font-medium hover:bg-surface-2">{t.lists.makeYours}</Link>
          <Link href={urls.compare(lang, segment, entries.slice(0, 2).map((e) => e.slug))} className="rounded-full border border-border bg-surface px-4 py-2 font-medium hover:bg-surface-2">{t.listsPage.compareTop(entries[0].name, entries[1].name)}</Link>
        </div>
      </div>
    </div>
  );
}
