import { Breadcrumbs, type Crumb } from "@/components/Breadcrumbs";
import { cleanCredit } from "@/lib/format";
import { getDictionary, type Locale } from "@/lib/i18n";

export type Banner = { url: string; credit: string | null; sourceUrl: string | null; caption?: string | null; blur?: boolean };

/**
 * Banners and stadium photographs in our own storage have an 800px version beside them (banners/sm/, stadiums/sm/), so a phone need not download
 * the 1600px one. Other addresses are left as they are.
 */
export function phoneVersion(url: string, across = 1): { srcSet?: string; sizes?: string } {
  const folder = url.match(/\/storage\/v1\/object\/public\/photos\/(banners|stadiums)\/(?!sm\/)/)?.[1];
  if (!folder) return {};
  return { srcSet: `${url.replace(`/${folder}/`, `/${folder}/sm/`)} 800w, ${url} 1600w`, sizes: across > 1 ? `${Math.round(100 / across)}vw` : "100vw" };
}

/**
 * Full-width photograph band behind the page header, darkened so white text reads on it in both themes.
 * It fills its (relative) parent and bleeds to the screen edges, so it takes no space of its own and
 * nothing shifts when the photo arrives.
 */
export function Backdrop({ banner }: { banner: Banner | null }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 -z-10 w-screen -translate-x-1/2 overflow-hidden bg-ink">
      {banner && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={banner.url} {...phoneVersion(banner.url)} alt="" decoding="async" className={`h-full w-full object-cover ${banner.blur ? "scale-125 object-[50%_25%] blur-2xl saturate-150" : "object-[50%_30%]"}`} />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/45 to-black/80" />
    </div>
  );
}

/**
 * The top of every page: backdrop photo, breadcrumbs, then badge, title, subtitle and an optional aside
 * (the grade ring), all in white over the photo. The photo's credit is shown as its licence requires.
 */
export function PageHero({ banner, banners, crumbs, badge, title, subtitle, aside, locale, children }: {
  banner: Banner | null; /** Several photos side by side (compare pages); used instead of `banner`. */ banners?: (Banner | null)[]; crumbs?: Crumb[]; badge?: React.ReactNode; title: React.ReactNode; subtitle?: React.ReactNode; aside?: React.ReactNode; locale: Locale; children?: React.ReactNode;
}) {
  const t = getDictionary(locale);
  return (
    <header className="relative -mt-6 mb-6 pb-4 pt-6 text-white sm:-mt-8 sm:pt-8">
      {banners && banners.some(Boolean) ? (
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 -z-10 flex w-screen -translate-x-1/2 overflow-hidden bg-ink">
          {banners.map((b, i) => (
            <div key={i} className="relative h-full flex-1 overflow-hidden border-r border-black/60 last:border-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {b && <img src={b.url} {...phoneVersion(b.url, banners.length)} alt="" decoding="async" className={`h-full w-full object-cover ${b.blur ? "scale-125 object-[50%_25%] blur-2xl saturate-150" : "object-[50%_30%]"}`} />}
            </div>
          ))}
          <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/45 to-black/80" />
        </div>
      ) : <Backdrop banner={banner} />}
      {crumbs && <Breadcrumbs items={crumbs} tone="dark" />}
      {/* On a phone the grade ring and its button sit in a row under the name, so the name keeps the full width. */}
      <div className="flex min-h-[9rem] flex-wrap items-end gap-3 pb-1 sm:min-h-[12rem] sm:flex-nowrap sm:gap-5">
        {badge && <span className="shrink-0 rounded-2xl bg-white/95 p-1.5 shadow-lg sm:p-2">{badge}</span>}
        <div className="min-w-0 flex-1">
          <h1 className="display break-words text-3xl [text-shadow:0_2px_12px_rgb(0_0_0/0.5)] sm:text-5xl lg:text-6xl">{title}</h1>
          {subtitle && <p className="mt-1.5 text-sm text-white/85 [text-shadow:0_1px_6px_rgb(0_0_0/0.6)] sm:text-base">{subtitle}</p>}
        </div>
        {aside && <div className="flex w-full shrink-0 sm:w-auto [&>span]:flex-row [&>span]:items-center sm:[&>span]:flex-col">{aside}</div>}
      </div>
      {children}
      {banners && banners.some((b) => b && !b.blur) && (
        <p className="mt-2 truncate text-[10px] text-white/60">{t.person.photo}: {banners.filter((b): b is Banner => Boolean(b && !b.blur)).map((b) => cleanCredit(b.credit) ?? "Wikimedia Commons").join(" · ")}</p>
      )}
      {!banners && banner && !banner.blur && (
        <p className="mt-2 truncate text-[10px] text-white/60">
          {banner.caption ? `${banner.caption} · ` : ""}{t.person.photo}:{" "}
          {banner.sourceUrl ? <a href={banner.sourceUrl} rel="noopener nofollow" className="underline-offset-2 hover:underline">{cleanCredit(banner.credit) ?? "Wikimedia Commons"}</a> : cleanCredit(banner.credit)}
        </p>
      )}
    </header>
  );
}
