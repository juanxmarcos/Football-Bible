import { OG_SIZE, profileCard } from "@/lib/og";

export const alt = "Football Bible";
export const size = OG_SIZE;
export const contentType = "image/png";

export function generateStaticParams() {
  return [{ lang: "en" }, { lang: "es" }];
}

/** The site's own share card, used by every page that has no card of its own. */
export default async function Image({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const es = lang === "es";
  return profileCard({ name: es ? "Cada club, jugador y entrenador, con nota de 0 a 10" : "Every club, player and manager, graded 0 to 10", line: es ? "Clubes, selecciones, jugadores, entrenadores y competiciones" : "Clubs, national teams, players, managers and competitions", grade: null, kind: es ? "Referencia y notas" : "Reference and ratings", lang });
}
