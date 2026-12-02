import { ImageResponse } from "next/og";
import { getComparison } from "@/lib/data/compare";
import { isLocale } from "@/lib/i18n";
import { TYPE_SEGMENTS, type TypeSegment } from "@/lib/urls";

export const alt = "Football Bible comparison";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The card shown when a comparison is shared: both names with their headline grades. Text only, no crests or photos. */
export default async function Image({ params }: { params: Promise<{ lang: string; type: string; matchup: string }> }) {
  const { lang, type, matchup } = await params;
  const slugs = decodeURIComponent(matchup).split("-vs-").filter(Boolean).slice(0, 2);
  const comparison = isLocale(lang) && type in TYPE_SEGMENTS && slugs.length === 2 ? await getComparison(lang, TYPE_SEGMENTS[type as TypeSegment], slugs).catch(() => null) : null;
  const overall = comparison?.grades.find((g) => g.isOverall);
  const sides = comparison ? comparison.entities.map((e, i) => ({ name: e.name, grade: typeof overall?.values[i] === "number" ? (overall.values[i] as number).toFixed(1) : null })) : [];
  const nameSize = (name: string) => (name.length > 18 ? 52 : name.length > 12 ? 64 : 78);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#0b0d0c", color: "#ffffff", padding: 56 }}>
        <div style={{ display: "flex", fontSize: 30, letterSpacing: 2, color: "#9aa39f" }}>
          <span style={{ color: "#ffffff", fontWeight: 700 }}>FOOTBALL</span><span>BIBLE</span>
        </div>
        {sides.length === 2 ? (
          <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "space-between" }}>
            {sides.flatMap((side, i) => [
              ...(i === 1 ? [<div key="vs" style={{ display: "flex", fontSize: 44, fontWeight: 700, color: "#9aa39f" }}>VS</div>] : []),
              <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: i === 0 ? "flex-start" : "flex-end", width: 470 }}>
                <div style={{ display: "flex", fontSize: nameSize(side.name), fontWeight: 700, lineHeight: 1.05, textAlign: i === 0 ? "left" : "right" }}>{side.name}</div>
                {side.grade && (
                  <div style={{ display: "flex", marginTop: 28, fontSize: 96, fontWeight: 700, color: "#34d399", border: "8px solid #34d399", borderRadius: 999, width: 230, height: 230, alignItems: "center", justifyContent: "center" }}>{side.grade}</div>
                )}
              </div>,
            ])}
          </div>
        ) : (
          <div style={{ display: "flex", flex: 1, alignItems: "center", fontSize: 84, fontWeight: 700 }}>Compare</div>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 28, color: "#9aa39f" }}>
          <span>{lang === "es" ? "Tu referencia del fútbol, con nota" : "Your football reference, graded"}</span>
          <span>football-bible.vercel.app</span>
        </div>
      </div>
    ),
    size,
  );
}
