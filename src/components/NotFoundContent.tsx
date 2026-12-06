"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const COPY = {
  en: { title: "We can't find that page", body: "The address may be mistyped, or the page may have moved. Search for a club, player, manager or competition, or start from one of these.", search: "Search", placeholder: "Search clubs, players, managers…", home: "Home", competitions: "Competitions", clubs: "Clubs", national: "National teams", players: "Players", managers: "Managers", compare: "Compare" },
  es: { title: "No encontramos esa página", body: "Puede que la dirección esté mal escrita o que la página se haya movido. Busca un club, jugador, entrenador o competición, o empieza por una de estas.", search: "Buscar", placeholder: "Busca clubes, jugadores, entrenadores…", home: "Inicio", competitions: "Competiciones", clubs: "Clubes", national: "Selecciones", players: "Jugadores", managers: "Entrenadores", compare: "Comparar" },
} as const;

/** What a reader sees at an address that leads nowhere: a plain explanation, a search box and the main sections. */
export function NotFoundContent() {
  const lang = usePathname()?.startsWith("/es") ? "es" : "en";
  const t = COPY[lang];
  const links = [
    [`/${lang}`, t.home], [`/${lang}/competitions`, t.competitions], [`/${lang}/clubs`, t.clubs], [`/${lang}/national-teams`, t.national],
    [`/${lang}/rankings/players`, t.players], [`/${lang}/rankings/managers`, t.managers], [`/${lang}/compare`, t.compare],
  ];
  return (
    <div className="mx-auto max-w-xl py-10 text-center sm:py-16" lang={lang}>
      <p className="font-mono text-sm font-semibold text-accent">404</p>
      <h1 className="display mt-2 text-3xl sm:text-4xl">{t.title}</h1>
      <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">{t.body}</p>
      <form action={`/${lang}/search`} role="search" className="mt-6 flex gap-2">
        <input type="search" name="q" required minLength={2} aria-label={t.search} placeholder={t.placeholder} className="min-w-0 flex-1 rounded-full border border-border bg-surface px-4 py-2.5 text-sm" />
        <button type="submit" className="rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent">{t.search}</button>
      </form>
      <ul className="mt-6 flex flex-wrap justify-center gap-2 text-sm font-medium">
        {links.map(([href, label]) => <li key={href}><Link href={href} className="inline-block rounded-full border border-border bg-surface px-4 py-2 hover:bg-surface-2">{label}</Link></li>)}
      </ul>
    </div>
  );
}
