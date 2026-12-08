/** Reading plain tables (rolls of honour, lists of finals) from Wikipedia articles. */
import { clean } from "./wikibox";

/** A cell's text without its attributes, and how many columns and rows it spans. */
function cell(raw: string): { text: string; cols: number; rows: number } {
  let depth = 0, bar = -1;
  for (let i = 0; i < raw.length; i++) {
    const two = raw.slice(i, i + 2);
    if (two === "[[" || two === "{{") { depth++; i++; } else if (two === "]]" || two === "}}") { depth--; i++; } else if (raw[i] === "|" && depth === 0) { bar = i; break; }
  }
  const attrs = bar > 0 && /^[^[\]{}]*=/.test(raw.slice(0, bar)) ? raw.slice(0, bar) : "";
  const span = (name: string) => Math.max(1, Math.min(200, Number(attrs.match(new RegExp(`${name}\\s*=\\s*"?(\\d+)`, "i"))?.[1] ?? 1)));
  return { text: (attrs ? raw.slice(bar + 1) : raw).trim(), cols: span("colspan"), rows: span("rowspan") };
}
/** A heading cell as plain lower-case words. */
export const plain = (c: string) => clean(c).replace(/\{\{abbr\|[^|}]*\|([^}]*)\}\}/gi, "$1").replace(/\{\{nowrap\|([^}]*)\}\}/gi, "$1").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/<[^>]+>/g, "").replace(/\{\{[^}]*\}\}/g, "").replace(/'''?/g, "").trim().toLowerCase();
export const WINNER = /^(winners?|champions?|cup winners?)\b/, SECOND = /^(runners?\s*[-– ]\s*up|finalists?|losing finalists?|second place|2nd place)\b/;
export type Table = { section: string; head: string[]; rows: string[][] };
/** The section a position in an article falls under: "Heading / Subheading". */
export function sectionsOf(text: string): (at: number) => string {
  const headings = [...text.matchAll(/^(={2,5})\s*(.+?)\s*\1\s*$/gm)].map((h) => ({ at: h.index!, level: h[1].length, name: h[2].replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/'''?/g, "").trim() }));
  return (at) => {
    const before = headings.filter((h) => h.at < at), own = before[before.length - 1];
    if (!own) return "";
    const parent = own.level > 2 ? [...before].reverse().find((h) => h.level < own.level) : undefined;
    return parent ? `${parent.name} / ${own.name}` : own.name;
  };
}
/**
 * Every table on a page that has a winner column: the section it sits in ("Heading / Subheading"),
 * its column headings (wherever the heading row is, and whether or not it is marked as one) and the rows under
 * them. Cells that span several rows or columns are repeated, so every row has its cells under the right heading.
 */
export function tablesOf(text: string, winner: RegExp = WINNER): Table[] {
  const sectionAt = sectionsOf(text);
  const out: Table[] = [];
  for (const start of text.matchAll(/^\{\|/gm)) {
    const body = text.slice(start.index! + 2).split(/^\|\}/m)[0];
    if (/^\s*\{\|/m.test(body)) continue; // a frame around other tables: those are read on their own
    const grid: string[][] = [];
    const carried = new Map<number, { text: string; left: number }>();
    for (const part of body.split(/^\|-.*$/m)) {
      const cells: { text: string; cols: number; rows: number }[] = [];
      for (const line of part.split(/\n(?=[!|])/)) {
        const mark = line.trimStart()[0];
        if ((mark !== "!" && mark !== "|") || /^\s*\|\+/.test(line)) continue;
        for (const piece of line.trimStart().slice(1).split(mark === "!" ? /!!|\|\|/ : /\|\|/)) cells.push(cell(piece));
      }
      if (!cells.length) continue;
      const row: string[] = [];
      const carry = () => { for (let c = carried.get(row.length); c; c = carried.get(row.length)) { if (--c.left === 0) carried.delete(row.length); row.push(c.text); } };
      for (const c of cells) {
        carry();
        for (let n = 0; n < c.cols; n++) { if (c.rows > 1) carried.set(row.length, { text: c.text, left: c.rows - 1 }); row.push(c.text); }
      }
      carry();
      grid.push(row);
    }
    for (let i = 0; i < Math.min(4, grid.length); i++) {
      const names = grid[i].map(plain);
      if (!names.some((h) => winner.test(h))) continue;
      out.push({ section: sectionAt(start.index!), head: names, rows: grid.slice(i + 1) });
      break;
    }
  }
  return out;
}
