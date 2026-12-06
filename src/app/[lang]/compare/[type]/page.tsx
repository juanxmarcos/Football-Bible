import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CompareShell } from "@/components/CompareShell";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { pageMetadata } from "@/lib/seo";
import { TYPE_SEGMENTS, urls, type TypeSegment } from "@/lib/urls";

type Props = PageProps<"/[lang]/compare/[type]">;

export async function generateStaticParams() {
  return locales.flatMap((lang) => Object.keys(TYPE_SEGMENTS).map((type) => ({ lang, type })));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, type } = await params;
  if (!isLocale(lang) || !(type in TYPE_SEGMENTS)) return {};
  const t = getDictionary(lang);
  return pageMetadata(lang, `${t.grades.compare} · ${t.grades.types[TYPE_SEGMENTS[type as TypeSegment]]}`, t.grades.compareTypeDescription(t.grades.types[TYPE_SEGMENTS[type as TypeSegment]]), { en: urls.compare("en", type), es: urls.compare("es", type) });
}

export default async function CompareTypePage({ params }: Props) {
  const { lang, type } = await params;
  if (!isLocale(lang) || !(type in TYPE_SEGMENTS)) notFound();
  return <CompareShell locale={lang} segment={type as TypeSegment} picked={[]} />;
}
