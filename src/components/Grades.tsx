import Link from "next/link";
import { getGradeRun } from "@/lib/data/grades";
import { getDictionary, type Locale } from "@/lib/i18n";
import { labelFor, type EntityGrades, type GradeLabel } from "@/lib/data/grades";
import { formatDate } from "@/lib/format";
import { urls } from "@/lib/urls";

/** Colour for a grade, chosen by its label's tone. */
const TONES: Record<string, string> = { elite: "var(--grade-elite)", strong: "var(--grade-strong)", average: "var(--grade-average)", weak: "var(--grade-weak)", neutral: "var(--muted)" };
/** The same tones for numbers set as text on the page's own surface: darker in the light theme, so they pass as small text. */
const TEXT_TONES: Record<string, string> = { elite: "var(--grade-elite-text)", strong: "var(--grade-strong-text)", average: "var(--grade-average-text)", weak: "var(--grade-weak-text)", neutral: "var(--muted)" };
export const toneText = (label: GradeLabel | null) => TEXT_TONES[label?.tone ?? "neutral"] ?? TEXT_TONES.neutral;
export const toneColor = (label: GradeLabel | null) => TONES[label?.tone ?? "neutral"] ?? TONES.neutral;

/** Dark circular badge with the grade inside and a ring filled in proportion to it. */
export function ScoreRing({ value, labels, size = "md" }: { value: number | null; labels: GradeLabel[]; size?: "sm" | "md" | "lg" }) {
  const px = size === "lg" ? 88 : size === "md" ? 44 : 34;
  const stroke = size === "lg" ? 6 : 3.5;
  const r = (px - stroke) / 2;
  const c = 2 * Math.PI * r;
  const color = toneColor(labelFor(value, labels));
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center rounded-full bg-ink" style={{ width: px, height: px }}>
      <svg width={px} height={px} className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx={px / 2} cy={px / 2} r={r} fill="none" stroke="var(--ink-border)" strokeWidth={stroke} />
        {value !== null && <circle cx={px / 2} cy={px / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(c * value) / 10} ${c}`} />}
      </svg>
      <span className={`relative font-mono font-bold tabular-nums ${size === "lg" ? "text-2xl" : size === "md" ? "text-sm" : "text-xs"}`} style={{ color: value === null ? "var(--on-ink-muted)" : color }}>
        {value === null ? "–" : value.toFixed(1)}
      </span>
    </span>
  );
}

/** Small line chart of how the overall grade has moved. Shown once there are at least two points. */
function HistoryChart({ history, locale }: { history: { date: string; value: number }[]; locale: Locale }) {
  if (history.length < 2) return null;
  const w = 280, h = 56, pad = 4;
  const x = (i: number) => pad + (i * (w - 2 * pad)) / (history.length - 1);
  const y = (v: number) => h - pad - (v / 10) * (h - 2 * pad);
  const path = history.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  return (
    <figure className="mt-3">
      <svg viewBox={`0 0 ${w} ${h}`} className="h-14 w-full" role="img" aria-label={`${history[0].value} → ${history.at(-1)!.value}`}>
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
      </svg>
      <figcaption className="flex justify-between font-mono text-[10px] text-muted">
        <span>{formatDate(history[0].date, locale)}</span><span>{formatDate(history.at(-1)!.date, locale)}</span>
      </figcaption>
    </figure>
  );
}

/** The grade panel on an entity page: overall ring and label, then each category with its bar and rationale. */
export async function GradePanel({ grades, locale }: { grades: EntityGrades | null; locale: Locale }) {
  const run = await getGradeRun();
  const t = getDictionary(locale);
  if (!grades || !grades.overall) return null;
  const overallLabel = labelFor(grades.overall.value, grades.labels);
  return (
    <section aria-labelledby="grades" className="card overflow-hidden">
      <div className="flex items-center gap-4 bg-ink p-4 text-on-ink">
        <ScoreRing value={grades.overall.value} labels={grades.labels} size="lg" />
        <div className="min-w-0">
          <h2 id="grades" className="text-xs font-semibold uppercase tracking-widest text-on-ink-muted">{grades.overall.name}</h2>
          <p className="display text-2xl" style={{ color: toneColor(overallLabel) }}>{overallLabel?.label}</p>
          <Link href={`/${locale}/how-we-grade`} className="text-xs text-on-ink-muted underline-offset-2 hover:underline">{t.nav.howWeGrade}</Link>
        </div>
      </div>
      {(["career", "current", "popularity", "info"] as const).map((measure) => {
        // Each published number has its own block: the headline value, then what it is made of and how much each part weighs.
        const all = grades.categories.filter((g) => g.measure === measure);
        // Extra information that does not apply to this entity (potential, for an established player) is left out.
        if (all.length === 0 || (measure === "info" && all.every((g) => g.value === null))) return null;
        const aggregate = measure === "career" ? grades.overall : all.find((g) => g.key === "current") ?? (all.length === 1 ? all[0] : null);
        const parts = all.filter((g) => g !== aggregate);
        const present = parts.filter((g) => g.value !== null && g.weight > 0);
        const used = present.reduce((sum, g) => sum + g.weight, 0);
        const headline = aggregate ? labelFor(aggregate.value, grades.labels) : null;
        const rows = parts.length ? parts : aggregate && measure !== "career" ? [aggregate] : [];
        return (
          <div key={measure} className="border-t border-border first:border-t-0">
            {measure !== "career" && aggregate && (
              <div className="flex items-baseline justify-between gap-3 bg-surface-2 px-4 py-2">
                <h3 className="text-xs font-semibold uppercase tracking-widest text-muted">{aggregate.name}</h3>
                <p className="shrink-0 font-mono text-base font-bold tabular-nums" style={{ color: toneText(headline) }}>{aggregate.value === null ? "–" : aggregate.value.toFixed(1)}</p>
              </div>
            )}
            <ul className="divide-y divide-border">
              {rows.map((g) => {
                const label = labelFor(g.value, grades.labels);
                const share = parts.length > 1 && g.value !== null && g.weight > 0 && used > 0 ? Math.round((100 * g.weight) / used) : null;
                // A single-part measure already shows its value in the heading above.
                const single = parts.length === 0;
                return (
                  <li key={g.key} className="px-4 py-3">
                    {!single && (
                      <>
                        <div className="flex items-baseline justify-between gap-3">
                          <h3 className="text-sm font-semibold">{g.name}{share !== null && <span className="ml-1.5 font-mono text-[11px] font-normal text-muted">{share}%</span>} {g.isOverride && <span className="ml-1 rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted">{t.grades.manual}</span>}</h3>
                          <p className="shrink-0 text-sm">
                            <span className="font-mono text-base font-bold tabular-nums" style={{ color: toneText(label) }}>{g.value === null ? "–" : g.value.toFixed(1)}</span>
                            {label && <span className="ml-1.5 text-xs text-muted">{label.label}</span>}
                          </p>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                          <div className="h-full rounded-full" style={{ width: `${((g.value ?? 0) / 10) * 100}%`, background: toneColor(label) }} />
                        </div>
                      </>
                    )}
                    {/* What kind of evidence the grade rests on, with the way to the formula. */}
                    {g.basis && t.grades.basis[g.basis as keyof typeof t.grades.basis] && (
                      <p className="mt-1.5 text-[11px]"><span className="rounded-full bg-surface-2 px-2 py-0.5 font-medium">{t.grades.basisLabel}: {t.grades.basis[g.basis as keyof typeof t.grades.basis]}</span> <Link href={`${urls.howWeGrade(locale)}#formula-${g.formulaKey}`} className="ml-1 text-accent hover:underline">{t.grades.howCalculated}</Link></p>
                    )}
                    {g.rationale && <p className={`${single ? "" : "mt-1.5 "}text-xs leading-relaxed text-muted`}>{g.rationale}</p>}
                    {g.basis === "estimate" && <p className="mt-1 text-xs leading-relaxed text-amber-700 dark:text-amber-400">{t.grades.estimateNote}</p>}
                  </li>
                );
              })}
            </ul>
            {measure === "career" && parts.some((g) => g.value === null && g.weight > 0) && <p className="border-t border-border px-4 py-2 text-[11px] text-muted">{t.grades.reweighted}</p>}
          </div>
        );
      })}
      <div className="border-t border-border px-4 py-3">
        {grades.overall.date && <p className="text-[11px] text-muted">{t.grades.asOf} {formatDate(grades.overall.date, locale)}{run?.dataCutoff ? ` · ${t.common.modelLine(run.modelVersion, formatDate(run.dataCutoff, locale))}` : ""}</p>}
        <HistoryChart history={grades.history} locale={locale} />
      </div>
    </section>
  );
}

/** The overall grade beside a page title: compact on phones, large from tablet up. */
export function HeaderRing({ grades }: { grades: EntityGrades | null }) {
  if (!grades?.overall) return null;
  return (
    <span className="ml-auto shrink-0">
      <span className="sm:hidden"><ScoreRing value={grades.overall.value} labels={grades.labels} size="md" /></span>
      <span className="hidden sm:inline-flex"><ScoreRing value={grades.overall.value} labels={grades.labels} size="lg" /></span>
    </span>
  );
}
