import { Suspense } from "react";
import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import { Geist_Mono, Outfit } from "next/font/google";
import Link from "next/link";
import { notFound } from "next/navigation";
import { siteConfig } from "../../../site.config";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { SearchBox } from "@/components/SearchBox";
import { urls } from "@/lib/urls";
import "./globals.css";

const outfit = Outfit({ variable: "--font-outfit", subsets: ["latin", "latin-ext"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  return {
    metadataBase: new URL(siteConfig.url),
    title: { default: `${siteConfig.name} — ${siteConfig.tagline[lang]}`, template: `%s | ${siteConfig.name}` },
    description: siteConfig.description[lang],
    applicationName: siteConfig.name,
    appleWebApp: { capable: true, title: siteConfig.shortName, statusBarStyle: "black-translucent" },
    icons: { icon: "/icon-192.png", apple: "/apple-icon.png" },
  };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" }] };

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = getDictionary(lang);
  // Wordmark: first word heavy, the rest light.
  const [nameFirst, ...rest] = siteConfig.name.split(" ");
  const nameRest = rest.join(" ");
  const navItems = [
    { href: urls.competitions(lang), label: t.nav.competitions },
    { href: urls.clubs(lang), label: t.nav.clubs },
    { href: urls.nationalTeams(lang), label: t.nav.nationalTeams },
    // Players and managers are browsed through their rankings, which can be narrowed to active or retired.
    { href: urls.rankings(lang, "players"), label: t.nav.players },
    { href: urls.rankings(lang, "managers"), label: t.nav.managers },
    { href: urls.rankings(lang), label: t.nav.rankings },
    { href: urls.compare(lang), label: t.nav.compare },
  ];

  return (
    <html lang={lang} className={`${outfit.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col overflow-x-clip font-sans">
        <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur">
          <div className="mx-auto flex w-full max-w-7xl items-center gap-3 px-4 py-2.5 sm:gap-6">
            <Link href={urls.home(lang)} className="shrink-0 text-lg uppercase leading-none tracking-tight">
              <span className="font-extrabold">{nameFirst}</span>
              {nameRest && <span className="font-light">{nameRest}</span>}
            </Link>
            <nav aria-label={t.nav.menu} className="hidden min-w-0 flex-1 xl:block">
              <ul className="flex gap-1 whitespace-nowrap text-sm font-medium">
                {navItems.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href} className="inline-block rounded-full px-2.5 py-1.5 text-muted hover:bg-surface-2 hover:text-foreground">
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="flex-1 xl:hidden" />
            <SearchBox lang={lang} labels={t.search} />
            {/* Opens this same page in the other language; until the address is known the links lead home. */}
            <Suspense fallback={<nav aria-label={t.common.language} className="flex shrink-0 rounded-full border border-border bg-surface-2 p-0.5 text-xs font-semibold">
                {locales.map((l) => (
                  <Link key={l} href={urls.home(l)} hrefLang={l} aria-current={l === lang ? "true" : undefined} className={`rounded-full px-2.5 py-1 uppercase ${l === lang ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground"}`}>{l}</Link>
                ))}
              </nav>}>
              <LanguageSwitcher lang={lang} label={t.common.language} />
            </Suspense>
          </div>
          {/* Below wide screens the menu gets its own scrolling row: seven sections do not fit beside the search box. */}
          <nav aria-label={t.nav.menu} className="overflow-x-auto border-t border-border px-2 xl:hidden">
            <ul className="flex gap-1 whitespace-nowrap text-sm font-medium">
              {navItems.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="inline-block px-3 py-2 text-muted hover:text-foreground">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </header>
        <main className="relative isolate mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:py-8">{children}</main>
        <footer className="border-t border-border px-4 py-5 text-center text-xs text-muted">
          <p>{siteConfig.name} · {siteConfig.tagline[lang]}</p>
          {/* Credits required by the data sources' terms. */}
          <p className="mt-1">{t.common.dataCredit}</p>
          <p className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1">
            <Link href={urls.howWeGrade(lang)} className="underline-offset-2 hover:underline">{t.nav.howWeGrade}</Link>
            <Link href={urls.lists(lang)} className="underline-offset-2 hover:underline">{t.lists.title}</Link>
            <Link href={urls.coverage(lang)} className="underline-offset-2 hover:underline">{t.common.coverageTitle}</Link>
            <Link href={urls.reportCorrection(lang)} className="underline-offset-2 hover:underline">{t.common.reportLink}</Link>
          </p>
        </footer>
        {/* Page views and a handful of named actions (comparison built, saved, shared; list made), without cookies. */}
        <Analytics />
      </body>
    </html>
  );
}
