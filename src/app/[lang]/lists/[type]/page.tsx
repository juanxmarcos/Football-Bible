import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ListBuilder } from "@/components/ListBuilder";
import { PageHero } from "@/components/PageHero";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { getRanking } from "@/lib/data/grades";
import { getDefaultBanner } from "@/lib/data/shared";
import { pageMetadata } from "@/lib/seo";
import { TYPE_SEGMENTS, urls, type TypeSegment } from "@/lib/urls";

type Props = PageProps<"/[lang]/lists/[type]">;

export function generateStaticParams() {
  return locales.flatMap((lang) => Object.keys(TYPE_SEGMENTS).map((type) => ({ lang, type })));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, type } = await params;
  if (!isLocale(lang) || !(type in TYPE_SEGMENTS)) return {};
  const t = getDictionary(lang);
  const kind = t.grades.types[TYPE_SEGMENTS[type as TypeSegment]];
  return pageMetadata(lang, t.listsPage.builderTitle(kind), t.listsPage.builderDescription(kind), { en: urls.lists("en", type), es: urls.lists("es", type) });
}

export default async function ListBuilderPage({ params }: Props) {
  const { lang, type } = await params;
  if (!isLocale(lang) || !(type in TYPE_SEGMENTS)) notFound();
  const segment = type as TypeSegment;
  const entityType = TYPE_SEGMENTS[segment];
  const t = getDictionary(lang);
  const kind = t.grades.types[entityType];
  const ours = (await getRanking(lang, entityType, "overall", null, 10))?.rows.map((r) => ({ name: r.name, slug: r.slug })) ?? [];
  const pill = (active: boolean) => `inline-block shrink-0 rounded-full px-3 py-1.5 text-sm font-medium ${active ? "bg-ink text-on-ink" : "bg-surface-2 text-muted hover:text-foreground"}`;

  return (
    <div>
      <PageHero locale={lang} banner={getDefaultBanner(`lists-${type}`)} crumbs={[{ name: t.common.home, href: urls.home(lang) }, { name: t.lists.title, href: urls.lists(lang, type) }]}
        title={t.listsPage.builderTitle(kind)} subtitle={t.lists.intro} />
      <nav aria-label={t.lists.title} className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto whitespace-nowrap px-4 [scrollbar-width:none]">
        {(Object.keys(TYPE_SEGMENTS) as TypeSegment[]).map((seg) => (
          <Link key={seg} href={urls.lists(lang, seg)} aria-current={seg === segment ? "page" : undefined} className={pill(seg === segment)}>{t.grades.types[TYPE_SEGMENTS[seg]]}</Link>
        ))}
      </nav>
      <div className="max-w-2xl">
        <ListBuilder key={segment} lang={lang} type={entityType} segment={segment} ours={ours} labels={t.lists.builder} />
        <p className="mt-3 text-xs leading-relaxed text-muted">{t.lists.privacy} <Link href={urls.rankings(lang, segment)} className="text-accent hover:underline">{t.listsPage.ourRanking(kind)} →</Link></p>
      </div>
    </div>
  );
}
