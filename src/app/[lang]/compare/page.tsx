import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CompareShell } from "@/components/CompareShell";
import { getDictionary, isLocale } from "@/lib/i18n";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

export async function generateMetadata({ params }: PageProps<"/[lang]/compare">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  const t = getDictionary(lang);
  return pageMetadata(lang, t.grades.compare, t.grades.compareIntro, { en: urls.compare("en"), es: urls.compare("es") });
}

export default async function ComparePage({ params }: PageProps<"/[lang]/compare">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  return <CompareShell locale={lang} segment="clubs" picked={[]} />;
}
