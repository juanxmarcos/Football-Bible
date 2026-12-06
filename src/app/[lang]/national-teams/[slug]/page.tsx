import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { siteConfig } from "../../../../../site.config";
import { AdSlot } from "@/components/AdSlot";
import { JsonLd } from "@/components/Breadcrumbs";
import { TeamBadge } from "@/components/TeamLink";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { GradePanel, HeaderRing } from "@/components/Grades";
import { PageHero } from "@/components/PageHero";
import { getEntityGrades } from "@/lib/data/grades";
import { getNationalTeam } from "@/lib/data/national";
import { getDefaultBanner, getTeamPhotoBanner } from "@/lib/data/shared";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

type Props = PageProps<"/[lang]/national-teams/[slug]">;

/** A handful are built ahead of time (and let the build check this route); the rest on first visit. */
export async function generateStaticParams() {
  const slugs: Record<string, string[]> = { en: ["spain", "argentina", "england", "france", "brazil", "germany"], es: ["espana", "argentina", "inglaterra", "francia", "brasil", "alemania"] };
  return locales.flatMap((lang) => slugs[lang].map((slug) => ({ lang, slug })));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!isLocale(lang)) return {};
  const team = await getNationalTeam(lang, slug);
  if (!team) return {};
  return pageMetadata(lang, team.name, getDictionary(lang).national.description(team.name), { en: urls.nationalTeam("en", team.slugs.en), es: urls.nationalTeam("es", team.slugs.es) }, false);
}

export default async function NationalTeamPage({ params }: Props) {
  const { lang, slug } = await params;
  if (!isLocale(lang)) notFound();
  const team = await getNationalTeam(lang, slug);
  if (!team) notFound();
  const t = getDictionary(lang);
  const grades = await getEntityGrades(lang, "national_team", team.id);
  const num = "px-2 py-1.5 text-right font-mono tabular-nums";
  const head = "px-2 py-1.5 text-right font-medium";
  const dash = t.common.notAvailable;

  const facts: [string, React.ReactNode][] = [
    [t.national.confederation, team.confederation],
    [t.national.fifaCode, team.code ? <span className="font-mono">{team.code}</span> : null],
    [t.club.manager, team.manager ? <Link href={urls.manager(lang, team.manager.slug)} className="text-accent hover:underline">{team.manager.name}</Link> : null],
  ];
  const squadGroups = team.squad
    ? (["GK", "DF", "MF", "FW", "other"] as const).map((key) => ({ key, players: team.squad!.players.filter((p) => (p.position ?? "other") === key) })).filter((g) => g.players.length > 0)
    : [];

  const peopleTable = (title: string, id: string, rows: { slug: string; name: string; caps: number | null; goals: number | null }[], bold: "caps" | "goals") => rows.length > 0 && (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-2 text-xl font-bold tracking-tight">{title}</h2>
      <div className="card overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead className="border-b border-border text-xs text-muted">
            <tr><th scope="col" className="px-2 py-1.5 text-left font-medium">{t.nav.players}</th><th scope="col" className={head}>{t.person.caps}</th><th scope="col" className={head}>{t.person.goals}</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.slug} className="border-b border-border last:border-0">
                <th scope="row" className="px-2 py-1.5 text-left font-medium"><Link href={urls.player(lang, r.slug)} className="hover:underline">{r.name}</Link></th>
                <td className={`${num} ${bold === "caps" ? "font-semibold" : ""}`}>{r.caps ?? dash}</td>
                <td className={`${num} ${bold === "goals" ? "font-semibold" : ""}`}>{r.goals ?? dash}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );

  return (
    <div>
      <JsonLd data={{ "@context": "https://schema.org", "@type": "SportsTeam", name: `${team.name} national football team`, sport: "Association football", url: `${siteConfig.url}${urls.nationalTeam(lang, team.slug)}` }} />

      <PageHero locale={lang} banner={await getTeamPhotoBanner(team.id) ?? getDefaultBanner(team.slugs.en)} crumbs={[
        { name: t.common.home, href: urls.home(lang) },
        { name: t.national.all, href: urls.nationalTeams(lang) },
        { name: team.name, href: urls.nationalTeam(lang, team.slug) },
      ]} title={team.name}
        badge={<TeamBadge team={{ id: team.id, name: team.code ?? team.name, kind: "national" }} size="lg" />}
        subtitle={[t.national.all, team.confederation].filter(Boolean).join(" · ")}
        aside={<span className="flex shrink-0 flex-col items-center gap-2"><HeaderRing grades={grades} /><Link href={urls.compare(lang, "national-teams", [team.slugs[lang] ?? team.slug])} className="rounded-full border border-white/40 bg-black/40 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm hover:bg-black/70">{t.grades.compareWith}</Link></span>} />

      <div className="my-5"><AdSlot placement="leaderboard" locale={lang} /></div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-8">
          {team.titles.length > 0 && (
            <section aria-labelledby="honours">
              <h2 id="honours" className="mb-2 text-xl font-bold tracking-tight">{t.club.honours}</h2>
              <ul className="space-y-2">
                {team.titles.map((row) => (
                  <li key={row.competition.slug} className="card px-3 py-2 text-sm">
                    <Link href={urls.competition(lang, row.competition.slug)} className="font-medium hover:underline">{row.competition.name}</Link>
                    {row.won.length > 0 && <p className="mt-1"><span className="font-medium">{t.club.champions} ({row.won.length}):</span> <span className="font-mono text-xs text-muted">{row.won.join(", ")}</span></p>}
                    {row.runnerUp.length > 0 && <p className="mt-1"><span className="font-medium">{t.club.runnersUp} ({row.runnerUp.length}):</span> <span className="font-mono text-xs text-muted">{row.runnerUp.join(", ")}</span></p>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {team.tournaments.length > 0 && (
            <section aria-labelledby="tournaments">
              <h2 id="tournaments" className="mb-2 text-xl font-bold tracking-tight">{t.national.tournaments}</h2>
              <div className="card overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead className="border-b border-border text-xs text-muted">
                    <tr><th scope="col" className="px-2 py-1.5 text-left font-medium">{t.national.tournament}</th><th scope="col" className="px-2 py-1.5 text-left font-medium">{t.national.result}</th></tr>
                  </thead>
                  <tbody>
                    {team.tournaments.map((row) => (
                      <tr key={`${row.competition.slug}-${row.seasonSlug}`} className="border-b border-border last:border-0">
                        <th scope="row" className="px-2 py-1.5 text-left font-medium">
                          <Link href={urls.season(lang, row.competition.slug, row.seasonSlug)} className="hover:underline">{row.competition.name} <span className="font-mono font-normal text-muted">{row.label}</span></Link>
                        </th>
                        <td className="px-2 py-1.5">{row.result ? t.national.results[row.result] ?? row.result : dash}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className="lg:hidden"><AdSlot placement="rectangle" locale={lang} /></div>

          {team.squad && (
            <section aria-labelledby="squad">
              <h2 id="squad" className="mb-2 text-xl font-bold tracking-tight">{t.national.squadAt} {team.squad.competition} <span className="font-mono text-base font-normal text-muted">{team.squad.label}</span></h2>
              <div className="card overflow-x-auto">
                <table className="w-full min-w-max border-collapse text-sm">
                  <thead className="border-b border-border text-xs text-muted">
                    <tr>
                      <th scope="col" className="sticky left-0 z-10 bg-surface px-2 py-1.5 text-left font-medium shadow-[1px_0_0_var(--border)]">{t.nav.players}</th>
                      <th scope="col" className="px-2 py-1.5 text-left font-medium">{t.table.club}</th>
                      <th scope="col" className={head}>{t.person.caps}</th>
                      <th scope="col" className={head}>{t.person.goals}</th>
                    </tr>
                  </thead>
                  {squadGroups.map((group) => (
                    <tbody key={group.key}>
                      <tr className="border-b border-border bg-surface-2"><th scope="colgroup" colSpan={4} className="sticky left-0 px-2 py-1 text-left text-[10px] font-semibold uppercase tracking-widest text-muted">{t.person.positionsPlural[group.key]}</th></tr>
                      {group.players.map((p) => (
                        <tr key={p.id} className="border-b border-border last:border-0">
                          <th scope="row" className="sticky left-0 z-10 max-w-[10.5rem] truncate bg-surface px-2 py-1.5 text-left font-medium shadow-[1px_0_0_var(--border)] sm:max-w-none"><Link href={urls.player(lang, p.slug)} className="hover:underline">{p.name}</Link></th>
                          <td className="whitespace-nowrap px-2 py-1.5 text-muted">{p.club ?? dash}</td>
                          <td className={num}>{p.caps ?? dash}</td>
                          <td className={num}>{p.goals ?? dash}</td>
                        </tr>
                      ))}
                    </tbody>
                  ))}
                </table>
              </div>
            </section>
          )}

          <div className="grid gap-8 md:grid-cols-2">
            {peopleTable(t.national.topScorers, "top-scorers", team.topScorers, "goals")}
            {peopleTable(t.national.mostCapped, "most-capped", team.mostCapped, "caps")}
          </div>
          {(team.topScorers.length > 0 || team.mostCapped.length > 0) && <p className="-mt-6 max-w-3xl text-xs text-muted">{t.national.listNote}</p>}
        </div>

        <aside className="order-first space-y-6 lg:order-none">
          <GradePanel grades={grades} locale={lang} />
          <section aria-labelledby="facts" className="card overflow-hidden">
            <h2 id="facts" className="border-b border-border px-3 py-2 text-sm font-semibold">{t.club.facts}</h2>
            <dl className="divide-y divide-border text-sm">
              {facts.filter(([, value]) => value).map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 px-3 py-1.5"><dt className="shrink-0 text-muted">{label}</dt><dd className="min-w-0 text-right">{value}</dd></div>
              ))}
            </dl>
          </section>
          <AdSlot placement="sidebar" locale={lang} />
        </aside>
      </div>
    </div>
  );
}
