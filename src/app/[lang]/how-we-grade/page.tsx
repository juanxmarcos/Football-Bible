import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/PageHero";
import { getDefaultBanner } from "@/lib/data/shared";
import { ScoreRing } from "@/components/Grades";
import { getDictionary, isLocale } from "@/lib/i18n";
import { getGradeConfig, type EntityType } from "@/lib/data/grades";
import { FORMULA_DOCS } from "@/lib/grading/docs";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

export async function generateMetadata({ params }: PageProps<"/[lang]/how-we-grade">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  const t = getDictionary(lang);
  return pageMetadata(lang, t.grades.title, t.grades.intro.slice(0, 155), { en: urls.howWeGrade("en"), es: urls.howWeGrade("es") });
}

export default async function HowWeGradePage({ params }: PageProps<"/[lang]/how-we-grade">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = getDictionary(lang);
  const { categories, labels } = await getGradeConfig(lang);
  const types: EntityType[] = ["club", "national_team", "player", "manager"];

  return (
    <div className="mx-auto max-w-3xl">
      <PageHero locale={lang} banner={getDefaultBanner("how-we-grade")} crumbs={[{ name: t.common.home, href: urls.home(lang) }, { name: t.grades.title, href: urls.howWeGrade(lang) }]} title={t.grades.title} subtitle={t.grades.intro} />

      <section className="mt-8">
        <h2 className="mb-3 text-xl font-bold tracking-tight">{t.grades.labelsTitle}</h2>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {labels.map((label) => (
            <li key={label.minScore} className="card flex items-center gap-3 px-3 py-2">
              <ScoreRing value={Math.min(10, label.minScore + 0.5)} labels={labels} size="sm" />
              <span className="min-w-0"><span className="block text-sm font-semibold">{label.label}</span><span className="block font-mono text-xs text-muted">{t.grades.from} {label.minScore.toFixed(1)}</span></span>
            </li>
          ))}
        </ul>
      </section>

      {types.map((type) => {
        const mine = categories.filter((c) => c.entityType === type);
        const overall = mine.find((c) => c.isOverall);
        return (
          <section key={type} className="mt-10" aria-labelledby={`type-${type}`}>
            <h2 id={`type-${type}`} className="display mb-3 text-2xl">{t.grades.types[type]}</h2>
            {(["career", "current", "popularity", "info"] as const).map((measure) => {
              const all = mine.filter((c) => !c.isOverall && c.measure === measure);
              if (all.length === 0) return null;
              const head = measure === "career" ? overall : all.find((c) => c.key === "current") ?? (all.length === 1 ? all[0] : undefined);
              const parts = all.filter((c) => c !== head);
              const total = parts.reduce((sum, c) => sum + c.weight, 0);
              return (
                <div key={measure} className="card mb-4 divide-y divide-border">
                  {head && (
                    <article className="bg-surface-2 px-4 py-3">
                      <h3 className="font-bold">{head.name}</h3>
                      {head.description && <p className="mt-0.5 text-sm text-muted">{head.description}</p>}
                      <p className="mt-2 text-sm leading-relaxed">{parts.length > 0 ? FORMULA_DOCS[measure === "career" ? "weighted_average" : "weighted_current"]?.[lang] : FORMULA_DOCS[head.formulaKey]?.[lang] ?? head.formulaKey}</p>
                    </article>
                  )}
                  {parts.map((c) => (
                    <article key={c.id} className="px-4 py-3">
                      <div className="flex items-baseline justify-between gap-3">
                        <h4 className="font-semibold">{c.name}</h4>
                        {total > 0 && c.weight > 0 && <p className="shrink-0 font-mono text-xs text-muted">{t.grades.weight}: {Math.round((100 * c.weight) / total)}%</p>}
                      </div>
                      {c.description && <p className="mt-0.5 text-sm text-muted">{c.description}</p>}
                      <p className="mt-2 text-sm leading-relaxed">{FORMULA_DOCS[c.formulaKey]?.[lang] ?? c.formulaKey}</p>
                      {Object.keys(c.params).length > 0 && (
                        <p className="mt-2 font-mono text-xs text-muted">{t.grades.custom}: {Object.entries(c.params).map(([k, v]) => `${k} = ${v}`).join(", ")}</p>
                      )}
                    </article>
                  ))}
                </div>
              );
            })}
          </section>
        );
      })}

      <section className="mt-10 space-y-6">
        <div><h2 className="mb-2 text-xl font-bold tracking-tight">{t.grades.notGraded}</h2><p className="text-sm leading-relaxed text-muted">{t.grades.notGradedText}</p></div>
        <div><h2 className="mb-2 text-xl font-bold tracking-tight">{t.grades.limits}</h2><p className="text-sm leading-relaxed text-muted">{t.grades.limitsText}</p></div>
      </section>
    </div>
  );
}
