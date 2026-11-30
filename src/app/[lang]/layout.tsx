import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { notFound } from "next/navigation";
import { siteConfig } from "../../../site.config";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { urls } from "@/lib/urls";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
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
  };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = getDictionary(lang);

  return (
    <html lang={lang} className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <header className="border-b border-border bg-surface">
          <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-3">
            <Link href={urls.home(lang)} className="text-lg font-semibold tracking-tight">
              {siteConfig.name}
            </Link>
            <nav aria-label={t.common.language} className="flex gap-1 text-sm">
              {locales.map((l) => (
                <Link
                  key={l}
                  href={urls.home(l)}
                  hrefLang={l}
                  aria-current={l === lang ? "true" : undefined}
                  className={`rounded px-2 py-1 uppercase ${l === lang ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`}
                >
                  {l}
                </Link>
              ))}
            </nav>
          </div>
          <nav aria-label={t.nav.menu} className="mx-auto w-full max-w-6xl overflow-x-auto px-4">
            <ul className="flex gap-5 whitespace-nowrap text-sm">
              {[
                { href: urls.competitions(lang), label: t.nav.competitions },
                { href: urls.clubs(lang), label: t.nav.clubs },
              ].map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="inline-block border-b-2 border-transparent py-2 text-muted hover:border-accent hover:text-foreground">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
        <footer className="border-t border-border px-4 py-4 text-center text-xs text-muted">
          {siteConfig.name} · {siteConfig.tagline[lang]}
        </footer>
      </body>
    </html>
  );
}
