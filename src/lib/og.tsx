import { ImageResponse } from "next/og";

export const OG_SIZE = { width: 1200, height: 630 };

/** The share card for one profile: the name, a line under it and the headline grade in a ring. Text only. */
export function profileCard({ name, line, grade, kind, lang }: { name: string; line: string | null; grade: number | null; kind: string; lang: string }): ImageResponse {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#0b0d0c", color: "#ffffff", padding: 56 }}>
        <div style={{ display: "flex", fontSize: 30, letterSpacing: 2, color: "#9aa39f" }}>
          <span style={{ color: "#ffffff", fontWeight: 700 }}>FOOTBALL</span><span>BIBLE</span>
        </div>
        <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexDirection: "column", width: 760 }}>
            <div style={{ display: "flex", fontSize: 28, letterSpacing: 4, color: "#34d399", textTransform: "uppercase" }}>{kind}</div>
            <div style={{ display: "flex", marginTop: 12, fontSize: name.length > 22 ? 68 : name.length > 14 ? 84 : 104, fontWeight: 700, lineHeight: 1.05 }}>{name}</div>
            {line && <div style={{ display: "flex", marginTop: 18, fontSize: 36, color: "#9aa39f" }}>{line}</div>}
          </div>
          {grade !== null && (
            <div style={{ display: "flex", fontSize: 112, fontWeight: 700, color: "#34d399", border: "9px solid #34d399", borderRadius: 999, width: 270, height: 270, alignItems: "center", justifyContent: "center" }}>{grade.toFixed(1)}</div>
          )}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 28, color: "#9aa39f" }}>
          <span>{lang === "es" ? "Tu referencia del fútbol, con nota" : "Your football reference, graded"}</span>
          <span>football-bible.vercel.app</span>
        </div>
      </div>
    ),
    OG_SIZE,
  );
}
