import { ImageResponse } from "next/og";
import { getListEntries, LIST_MAX } from "@/lib/data/lists";
import { getDictionary, isLocale } from "@/lib/i18n";
import { TYPE_SEGMENTS, type TypeSegment } from "@/lib/urls";

export const alt = "A reader's top ten on Football Bible";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The card shown when a list is shared: its title and the names in the reader's order. Text only. */
export default async function Image({ params }: { params: Promise<{ lang: string; type: string; items: string }> }) {
  const { lang, type, items } = await params;
  const slugs = decodeURIComponent(items).split(".").filter((s) => /^[a-z0-9-]{1,80}$/.test(s)).slice(0, LIST_MAX);
  const ok = isLocale(lang) && type in TYPE_SEGMENTS && slugs.length >= 3;
  const entries = ok ? (await getListEntries(lang, TYPE_SEGMENTS[type as TypeSegment], slugs).catch(() => null))?.entries ?? [] : [];
  const title = ok ? getDictionary(lang).listsPage.sharedTitle(entries.length, getDictionary(lang).grades.types[TYPE_SEGMENTS[type as TypeSegment]]) : "Football Bible";
  // Up to five names a column, so ten fit without shrinking below a readable size.
  const columns = [entries.slice(0, 5), entries.slice(5, 10)].filter((c) => c.length > 0);
  const fontSize = entries.length > 5 ? 38 : 50;
  const short = (name: string) => (name.length > 24 ? `${name.slice(0, 23)}…` : name);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#0b0d0c", color: "#ffffff", padding: 56 }}>
        <div style={{ display: "flex", fontSize: 30, letterSpacing: 2, color: "#9aa39f" }}>
          <span style={{ color: "#ffffff", fontWeight: 700 }}>FOOTBALL</span><span>BIBLE</span>
        </div>
        <div style={{ display: "flex", marginTop: 26, fontSize: 68, fontWeight: 700, lineHeight: 1.05 }}>{title}</div>
        <div style={{ display: "flex", flex: 1, marginTop: 26, gap: 48 }}>
          {columns.map((column, c) => (
            <div key={c} style={{ display: "flex", flexDirection: "column", flex: 1, gap: 10 }}>
              {column.map((entry, i) => (
                <div key={entry.id} style={{ display: "flex", alignItems: "baseline", fontSize }}>
                  <span style={{ display: "flex", width: 70, color: "#34d399", fontWeight: 700 }}>{c * 5 + i + 1}</span>
                  <span style={{ display: "flex", fontWeight: 600 }}>{short(entry.name)}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 28, color: "#9aa39f" }}>
          <span>{lang === "es" ? "La clasificación de un lector" : "A reader's own ranking"}</span>
          <span>football-bible.vercel.app</span>
        </div>
      </div>
    ),
    size,
  );
}
