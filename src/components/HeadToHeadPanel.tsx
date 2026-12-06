"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

export type H2HBadge = { src: string; flag: boolean } | null;
export type H2HRow = {
  id: number; dateLabel: string; year: number; competition: string; competitionKey: string; season: string; seasonHref: string | null;
  home: string; away: string; homeBadge: H2HBadge; awayBadge: H2HBadge; homeScore: number; awayScore: number;
  /** Which of the two compared sides was at home, the side that won (null for a draw), and whether penalties decided it. */
  homeSide: 0 | 1; winner: 0 | 1 | null; shootout: boolean;
  /** Players: whether our scorer records show each of the two scoring in this match. */
  scored?: [boolean, boolean]; hasScorers?: boolean; competitionHref?: string;
};
export type H2HLabels = {
  recorded: string; draws: string; wins: string; goals: string; matches: string; date: string; home: string; away: string; score: string;
  allCompetitions: string; allYears: string; competition: string; years: string; covered: string; shootouts: string; showAll: string; showFewer: string;
  filtered: string; pens: string; none: string;
  recordedTeams: string; winsTeams: string; teamCaveat: string; scorerNone: string; scorerEvidence: string; scored: string; uncertainTitle: string; uncertainNote: string; sourceLink: string;
  /** Wording for a narrowed view: "in {name}", the decade, the note that the summary above covers the whole archive, and the way back. */
  scopeIn: string; decade: string; filteredNote: string; clear: string;
};

const FIRST = 12;
const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));
/** A label written "one|other" takes the first form for exactly one and the second for none or several. */
const count = (text: string, n: number, values: Record<string, string | number> = {}) => { const [one, other = one] = text.split("|"); return fill(n === 1 ? one : other, { n, ...values }); };

function Badge({ badge, name }: { badge: H2HBadge; name: string }) {
  if (!badge) return <span aria-hidden="true" className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] bg-surface-2 text-[10px] font-semibold uppercase text-muted">{name.charAt(0)}</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={badge.src} alt="" width={20} height={badge.flag ? 15 : 20} loading="lazy" decoding="async" className={badge.flag ? "inline-block shrink-0 rounded-[3px] border border-border object-cover" : "crest inline-block h-5 w-5 shrink-0 object-contain"} />;
}

/**
 * The head-to-head record and the matches behind it. The record is always counted from the matches on screen,
 * so choosing a competition or a period changes both together and the heading says which sample is shown.
 */
export function HeadToHeadPanel({ names, rows, labels, teams = null, uncertain = [] }: {
  names: [string, string]; rows: H2HRow[]; labels: H2HLabels;
  /** Set when the two are people: the matches are their teams', and for players nothing says either took part. */
  teams?: "player" | "manager" | null;
  /** Matches in a year one of them moved, where only the year is on record. Listed apart, in no total. */
  uncertain?: H2HRow[];
}) {
  const [competition, setCompetition] = useState("all");
  const [era, setEra] = useState("all");
  const [open, setOpen] = useState(false);

  const competitions = useMemo(() => {
    const by = new Map<string, { name: string; count: number; from: number; to: number; href?: string }>();
    for (const r of rows) {
      const c = by.get(r.competitionKey) ?? { name: r.competition, count: 0, from: r.year, to: r.year, href: r.competitionHref };
      c.count++; c.from = Math.min(c.from, r.year); c.to = Math.max(c.to, r.year);
      by.set(r.competitionKey, c);
    }
    return [...by].map(([key, c]) => ({ key, ...c })).sort((a, b) => b.count - a.count);
  }, [rows]);
  const decades = useMemo(() => [...new Set(rows.map((r) => Math.floor(r.year / 10) * 10))].sort((a, b) => b - a), [rows]);

  const pass = (r: H2HRow) => (competition === "all" || r.competitionKey === competition) && (era === "all" || Math.floor(r.year / 10) * 10 === Number(era));
  const shown = rows.filter(pass), doubtful = uncertain.filter(pass);
  const withScorers = shown.filter((r) => r.hasScorers).length;
  const wins: [number, number] = [0, 0], goals: [number, number] = [0, 0];
  let draws = 0, shootouts = 0, scoredA = 0, scoredB = 0, scoredBoth = 0;
  for (const r of shown) {
    if (r.winner === null) draws++; else wins[r.winner]++;
    if (r.shootout) shootouts++;
    if (r.scored?.[0]) scoredA++;
    if (r.scored?.[1]) scoredB++;
    if (r.scored?.[0] && r.scored?.[1]) scoredBoth++;
    goals[r.homeSide] += r.homeScore; goals[(1 - r.homeSide) as 0 | 1] += r.awayScore;
  }
  const filtered = competition !== "all" || era !== "all";
  const activeName = [competition === "all" ? null : competitions.find((c) => c.key === competition)?.name, era === "all" ? null : fill(labels.decade, { d: era })].filter(Boolean).join(", ");
  const visible = open ? shown : shown.slice(0, FIRST);
  const chip = (active: boolean) => `rounded-full px-3 py-1.5 text-xs font-medium ${active ? "bg-ink text-on-ink" : "bg-surface-2 text-muted hover:text-foreground"}`;

  const clear = filtered ? <button type="button" onClick={() => { setCompetition("all"); setEra("all"); }} className="font-medium text-accent underline-offset-2 hover:underline">{labels.clear}</button> : null;

  const table = (list: H2HRow[]) => (
      <div className="card mt-4 overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead className="border-b border-border text-xs text-muted">
            <tr><th scope="col" className="px-3 py-2 text-left font-medium">{labels.date}</th><th scope="col" className="px-2 py-2 text-right font-medium">{labels.home}</th><th scope="col" className="px-1 py-2 text-center font-medium">{labels.score}</th><th scope="col" className="px-2 py-2 text-left font-medium">{labels.away}</th></tr>
          </thead>
          <tbody>
            {list.map((m) => {
              const homeWon = m.winner === m.homeSide, awayWon = m.winner !== null && m.winner !== m.homeSide;
              return (
                <tr key={m.id} className="border-b border-border last:border-0">
                  <td className="py-2 pl-3 pr-1 align-top">
                    <span className="block whitespace-nowrap font-mono text-xs tabular-nums">{m.dateLabel}</span>
                    {m.seasonHref ? <Link href={m.seasonHref} className="block max-w-[6.5rem] truncate text-[11px] text-muted underline-offset-2 hover:text-foreground hover:underline sm:max-w-none">{m.competition} {m.season}</Link> : <span className="block max-w-[6.5rem] truncate text-[11px] text-muted sm:max-w-none">{m.competition} {m.season}</span>}
                    {(m.scored?.[0] || m.scored?.[1]) && <span className="block text-[11px] text-accent">{[m.scored[0] ? names[0] : null, m.scored[1] ? names[1] : null].filter(Boolean).join(", ")}: {labels.scored}</span>}
                  </td>
                  <td className={`px-2 py-2 text-right ${homeWon ? "font-semibold" : "text-muted"}`}><span className="inline-flex items-center justify-end gap-1.5">{m.home}<Badge badge={m.homeBadge} name={m.home} /></span></td>
                  <td className="whitespace-nowrap px-1 py-2 text-center font-mono font-semibold tabular-nums">{m.homeScore}–{m.awayScore}{m.shootout && <span className="block text-[10px] font-normal text-muted">{labels.pens}</span>}</td>
                  <td className={`px-2 py-2 text-left ${awayWon ? "font-semibold" : "text-muted"}`}><span className="inline-flex items-center gap-1.5"><Badge badge={m.awayBadge} name={m.away} />{m.away}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
  );

  return (
    <div>
      {/* What the record covers, beside the record: each competition with the years and number of matches we hold. */}
      <p className="mb-3 text-xs leading-relaxed text-muted">
        <span className="font-semibold text-foreground">{labels.covered}</span>{" "}
        {competitions.map((c, i) => (
          <span key={c.key}>{i > 0 && " · "}{c.href ? <Link href={c.href} className="underline-offset-2 hover:text-foreground hover:underline">{c.name}</Link> : c.name} {c.from === c.to ? c.from : `${c.from}–${c.to}`} ({c.count})</span>
        ))}
      </p>

      <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label={labels.competition}>
        <button type="button" aria-pressed={competition === "all"} onClick={() => setCompetition("all")} className={chip(competition === "all")}>{labels.allCompetitions}</button>
        {competitions.length > 1 && competitions.map((c) => (
          <button key={c.key} type="button" aria-pressed={competition === c.key} onClick={() => setCompetition(c.key)} className={chip(competition === c.key)}>{c.name} <span className="font-mono tabular-nums">{c.count}</span></button>
        ))}
        {decades.length > 1 && (
          <label className="ml-auto flex items-center gap-1.5 text-xs text-muted">
            {labels.years}
            <select value={era} onChange={(e) => setEra(e.target.value)} className="rounded-full border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground">
              <option value="all">{labels.allYears}</option>
              {decades.map((d) => <option key={d} value={d}>{fill(labels.decade, { d })}</option>)}
            </select>
          </label>
        )}
      </div>

      {shown.length === 0 ? (
        <p className="card p-4 text-sm text-muted" aria-live="polite" data-h2h-count="0">{fill(labels.none, { name: activeName })} {clear}</p>
      ) : (
        <>
          <div className="card overflow-hidden">
            <p className="border-b border-border px-3 py-2 text-center text-xs text-muted" aria-live="polite" data-h2h-count={shown.length}>
              <span className="font-semibold text-foreground">{count(teams ? labels.recordedTeams : labels.recorded, shown.length)}</span>{filtered && <> <span className="font-semibold text-accent">{fill(labels.scopeIn, { name: activeName })}</span></>}
              {/* The short answer at the top of the page speaks of the whole archive; a narrowed view says so. */}
              {filtered && <span className="mt-0.5 block">{count(labels.filteredNote, rows.length)} {clear}</span>}
            </p>
            <div className="grid grid-cols-3 text-center">
              {[{ label: fill(teams === "player" ? labels.winsTeams : labels.wins, { name: names[0] }), value: wins[0], lead: wins[0] > wins[1] }, { label: labels.draws, value: draws, lead: false }, { label: fill(teams === "player" ? labels.winsTeams : labels.wins, { name: names[1] }), value: wins[1], lead: wins[1] > wins[0] }].map((cell, i) => (
                <div key={i} className="px-2 py-4">
                  <p className={`display text-4xl ${cell.lead ? "text-accent" : ""}`}>{cell.value}</p>
                  <p className="mt-1 text-xs text-muted">{cell.label}</p>
                </div>
              ))}
            </div>
            {teams === "player" && <p className="border-t border-border px-3 py-2 text-center text-xs font-medium text-amber-700 dark:text-amber-400">{labels.teamCaveat}</p>}
            <div className="flex h-2 w-full" aria-hidden="true">
              <span className="bg-accent" style={{ width: `${(100 * wins[0]) / shown.length}%` }} />
              <span className="bg-muted/40" style={{ width: `${(100 * draws) / shown.length}%` }} />
              <span className="bg-foreground/70" style={{ width: `${(100 * wins[1]) / shown.length}%` }} />
            </div>
            <dl className="grid grid-cols-3 border-t border-border text-center text-sm">
              <div className="px-2 py-2.5"><dt className="text-xs text-muted">{labels.goals}</dt><dd className="font-mono font-semibold tabular-nums">{goals[0]}</dd></div>
              <div className="px-2 py-2.5"><dt className="text-xs text-muted">{labels.matches}</dt><dd className="font-mono font-semibold tabular-nums">{shown.length}</dd></div>
              <div className="px-2 py-2.5"><dt className="text-xs text-muted">{labels.goals}</dt><dd className="font-mono font-semibold tabular-nums">{goals[1]}</dd></div>
            </dl>
            {shootouts > 0 && <p className="border-t border-border px-3 py-2 text-center text-xs text-muted">{count(labels.shootouts, shootouts)}</p>}
            {teams === "player" && <p className="border-t border-border px-3 py-2 text-center text-xs text-muted">{scoredA + scoredB === 0 ? labels.scorerNone : fill(labels.scorerEvidence, { held: withScorers, n: shown.length, a: names[0], x: scoredA, b: names[1], y: scoredB, z: scoredBoth })}</p>}
          </div>

          {table(visible)}
          {shown.length > FIRST && (
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-3 rounded-full border border-border bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-2">
              {open ? labels.showFewer : fill(labels.showAll, { n: shown.length })}
            </button>
          )}
        </>
      )}
      {doubtful.length > 0 && (
        <details className="card mt-4 p-0">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">{fill(labels.uncertainTitle, { n: doubtful.length })}</summary>
          <p className="border-t border-border px-4 py-2 text-xs leading-relaxed text-muted">{labels.uncertainNote}</p>
          <div className="[&>div]:mt-0 [&>div]:rounded-none [&>div]:border-x-0 [&>div]:border-b-0 [&>div]:shadow-none">{table(doubtful)}</div>
        </details>
      )}
    </div>
  );
}
