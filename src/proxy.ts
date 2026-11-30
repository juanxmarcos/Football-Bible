import { NextResponse, type NextRequest } from "next/server";
import { siteConfig } from "../site.config";

/** Sends requests without a locale prefix to /en or /es, based on the browser language. */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasLocale = siteConfig.locales.some((l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`));
  if (hasLocale) return;

  const accepted = (request.headers.get("accept-language") ?? "")
    .split(",")
    .map((part) => part.split(";")[0].trim().slice(0, 2).toLowerCase());
  const locale = accepted.find((l) => (siteConfig.locales as readonly string[]).includes(l)) ?? siteConfig.defaultLocale;

  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname === "/" ? "" : pathname}`;
  return NextResponse.redirect(url);
}

export const config = {
  // Skip Next internals, API routes and any file with an extension (icons, manifest, sitemap...).
  matcher: ["/((?!_next|api|.*\\..*).*)"],
};
