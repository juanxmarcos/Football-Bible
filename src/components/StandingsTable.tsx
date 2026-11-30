import { getDictionary, type Locale } from "@/lib/i18n";
import type { StandingRow } from "@/lib/data/competitions";
import { TeamLink } from "./TeamLink";

/**
 * League table. On narrow screens the position and team columns stay pinned while the
 * numbers scroll sideways; on desktop everything fits and extra columns are shown.
 */
export function StandingsTable({ rows, locale, compact = false }: { rows: StandingRow[]; locale: Locale; compact?: boolean }) {
  const t = getDictionary(locale).table;
  const num = "px-2 py-1.5 text-right font-mono tabular-nums";
  const head = "px-2 py-1.5 text-right font-medium";
  const extra = compact ? "hidden" : "";
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-max border-collapse text-sm">
        <thead className="border-b border-border text-xs text-muted">
          <tr>
            <th scope="col" className="sticky left-0 z-10 w-8 bg-surface first:rounded-tl-2xl px-2 py-1.5 text-right font-medium"><abbr title={t.position} className="no-underline">{t.pos}</abbr></th>
            <th scope="col" className="sticky left-8 z-10 bg-surface px-2 py-1.5 text-left font-medium shadow-[1px_0_0_var(--border)]">{t.team}</th>
            <th scope="col" className={head}><abbr title={t.playedLong} className="no-underline">{t.played}</abbr></th>
            <th scope="col" className={`${head} ${extra}`}><abbr title={t.wonLong} className="no-underline">{t.won}</abbr></th>
            <th scope="col" className={`${head} ${extra}`}><abbr title={t.drawnLong} className="no-underline">{t.drawn}</abbr></th>
            <th scope="col" className={`${head} ${extra}`}><abbr title={t.lostLong} className="no-underline">{t.lost}</abbr></th>
            <th scope="col" className={`${head} ${extra}`}><abbr title={t.goalsForLong} className="no-underline">{t.goalsFor}</abbr></th>
            <th scope="col" className={`${head} ${extra}`}><abbr title={t.goalsAgainstLong} className="no-underline">{t.goalsAgainst}</abbr></th>
            <th scope="col" className={head}><abbr title={t.goalDifferenceLong} className="no-underline">{t.goalDifference}</abbr></th>
            <th scope="col" className={head}><abbr title={t.pointsLong} className="no-underline">{t.points}</abbr></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const gd = r.goalsFor - r.goalsAgainst;
            return (
              <tr key={r.team.id} className="border-b border-border last:border-0">
                <td className="sticky left-0 z-10 w-8 bg-surface first:rounded-tl-2xl px-2 py-1.5 text-right font-mono tabular-nums text-muted">{r.position}</td>
                <th scope="row" className="sticky left-8 z-10 max-w-[11rem] truncate bg-surface px-2 py-1.5 text-left font-medium shadow-[1px_0_0_var(--border)] sm:max-w-none">
                  <TeamLink team={r.team} locale={locale} />
                  {r.pointsDeducted > 0 && <span className="ml-1 text-xs font-normal text-muted" title={`${r.pointsDeducted} ${t.deduction}`}>(−{r.pointsDeducted})</span>}
                </th>
                <td className={num}>{r.played}</td>
                <td className={`${num} ${extra}`}>{r.won}</td>
                <td className={`${num} ${extra}`}>{r.drawn}</td>
                <td className={`${num} ${extra}`}>{r.lost}</td>
                <td className={`${num} ${extra}`}>{r.goalsFor}</td>
                <td className={`${num} ${extra}`}>{r.goalsAgainst}</td>
                <td className={num}>{gd > 0 ? `+${gd}` : gd}</td>
                <td className={`${num} font-semibold`}>{r.points}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
