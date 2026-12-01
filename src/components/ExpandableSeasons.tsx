"use client";

import Link from "next/link";
import { Fragment, useState } from "react";

export type SeasonColumn = { key: string; label: string; title?: string; strong?: boolean };
export type SeasonDetailRow = { label: string; href?: string; values: Record<string, string | number | null> };
export type SeasonGroup = { id: string; label: string; summary: string; totals: Record<string, string | number | null>; details: SeasonDetailRow[] };

/**
 * One row per season with everything added together. Clicking a season opens the rows behind it,
 * one per competition. The first column stays pinned when the table scrolls sideways on a phone.
 */
export function ExpandableSeasons({ groups, columns, seasonLabel, detailLabel, openFirst = false }: {
  groups: SeasonGroup[]; columns: SeasonColumn[]; seasonLabel: string; detailLabel: string; openFirst?: boolean;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set(openFirst && groups[0] ? [groups[0].id] : []));
  const toggle = (id: string) => setOpen((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const num = "px-2 py-1.5 text-right font-mono tabular-nums";
  const show = (v: string | number | null | undefined) => (v === null || v === undefined ? "–" : v);

  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-max border-collapse text-sm">
        <thead className="border-b border-border text-xs text-muted">
          <tr>
            <th scope="col" className="sticky left-0 z-10 bg-surface px-2 py-1.5 text-left font-medium shadow-[1px_0_0_var(--border)]">{seasonLabel}</th>
            <th scope="col" className="hidden px-2 py-1.5 text-left font-medium sm:table-cell">{detailLabel}</th>
            {columns.map((c) => <th key={c.key} scope="col" className="px-2 py-1.5 text-right font-medium">{c.title ? <abbr title={c.title} className="no-underline">{c.label}</abbr> : c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => {
            const isOpen = open.has(group.id);
            return (
              <Fragment key={group.id}>
                <tr className="border-b border-border last:border-0">
                  <th scope="row" className="sticky left-0 z-10 bg-surface p-0 text-left font-normal shadow-[1px_0_0_var(--border)]">
                    {group.details.length > 1 ? (
                      <button type="button" onClick={() => toggle(group.id)} aria-expanded={isOpen} className="flex w-full items-center gap-1.5 whitespace-nowrap px-2 py-1.5 text-left font-mono font-semibold tabular-nums text-accent">
                        <span aria-hidden="true" className={`inline-block text-[10px] transition-transform ${isOpen ? "rotate-90" : ""}`}>▶</span>
                        {group.label}
                      </button>
                    ) : (
                      // One competition only: nothing to open, so no control and no duplicate row.
                      <span className="block whitespace-nowrap px-2 py-1.5 pl-[1.4rem] font-mono font-semibold tabular-nums">{group.label}</span>
                    )}
                  </th>
                  <td className="hidden px-2 py-1.5 text-muted sm:table-cell">{group.summary}</td>
                  {columns.map((c) => <td key={c.key} className={`${num} ${c.strong ? "font-semibold" : ""}`}>{show(group.totals[c.key])}</td>)}
                </tr>
                {isOpen && group.details.length > 1 && group.details.map((row) => (
                  <tr key={`${group.id}-${row.label}`} className="border-b border-border bg-surface-2 last:border-0">
                    <th scope="row" className="sticky left-0 z-10 max-w-[9rem] truncate bg-surface-2 py-1.5 pl-7 pr-2 text-left text-xs font-medium shadow-[1px_0_0_var(--border)] sm:max-w-none sm:text-sm">
                      <span className="sm:hidden">{row.href ? <Link href={row.href} className="hover:underline">{row.label}</Link> : row.label}</span>
                    </th>
                    <td className="hidden px-2 py-1.5 sm:table-cell">{row.href ? <Link href={row.href} className="hover:underline">{row.label}</Link> : row.label}</td>
                    {columns.map((c) => <td key={c.key} className={`${num} text-muted`}>{show(row.values[c.key])}</td>)}
                  </tr>
                ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
