import Link from "next/link";
import { getDictionary, type Locale } from "@/lib/i18n";
import type { ScorerRow } from "@/lib/data/people";
import { urls } from "@/lib/urls";
import { TeamLink } from "./TeamLink";

/** Goals, assists and appearances for a list of scorers. The team column is hidden when every row is the same club. */
export function ScorersTable({ rows, locale, showTeam = true }: { rows: ScorerRow[]; locale: Locale; showTeam?: boolean }) {
  const t = getDictionary(locale);
  const num = "px-2 py-1.5 text-right font-mono tabular-nums";
  const head = "px-2 py-1.5 text-right font-medium";
  return (
    <div className="card overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead className="border-b border-border text-xs text-muted">
          <tr>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">{t.nav.players}</th>
            {showTeam && <th scope="col" className="hidden px-2 py-1.5 text-left font-medium sm:table-cell">{t.table.team}</th>}
            <th scope="col" className={head}>{t.person.apps}</th>
            <th scope="col" className={head}>{t.person.goals}</th>
            <th scope="col" className={head}>{t.person.assists}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.person.slug}-${r.team.id}-${i}`} className="border-b border-border last:border-0">
              <th scope="row" className="px-2 py-1.5 text-left font-medium">
                <Link href={urls.player(locale, r.person.slug)} className="hover:underline">{r.person.name}</Link>
                {showTeam && <span className="block text-xs font-normal text-muted sm:hidden">{r.team.name}</span>}
                {r.breakdown && <span className="block text-xs font-normal text-muted">{r.breakdown}</span>}
              </th>
              {showTeam && <td className="hidden px-2 py-1.5 sm:table-cell"><TeamLink team={r.team} locale={locale} /></td>}
              <td className={num}>{r.appearances ?? t.common.notAvailable}</td>
              <td className={`${num} font-semibold`}>{r.goals}</td>
              <td className={num}>{r.assists ?? t.common.notAvailable}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
