import { getDictionary, type Locale } from "@/lib/i18n";

export type Banner = { url: string; credit: string | null; sourceUrl: string | null; caption?: string | null };

/**
 * Dark banner behind a page title. With a photo (a stadium, usually) it fills the panel under a gradient
 * so the text stays readable; without one the panel is a plain dark gradient. Height is fixed per
 * breakpoint, so nothing moves when the photo arrives.
 */
export function PageHero({ banner, badge, title, subtitle, aside, locale }: {
  banner: Banner | null; badge: React.ReactNode; title: string; subtitle?: React.ReactNode; aside?: React.ReactNode; locale: Locale;
}) {
  const t = getDictionary(locale);
  return (
    <header className="relative isolate overflow-hidden rounded-3xl bg-ink text-on-ink">
      {banner && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={banner.url} alt="" fetchPriority="high" decoding="async" className="absolute inset-0 -z-20 h-full w-full object-cover" />
      )}
      <div className={`absolute inset-0 -z-10 ${banner ? "bg-gradient-to-t from-black via-black/70 to-black/25" : "bg-[radial-gradient(120%_140%_at_0%_0%,#1f2937_0%,#0a0a0a_60%)]"}`} />
      <div className="flex min-h-[11rem] items-end gap-3 p-4 sm:min-h-[15rem] sm:gap-5 sm:p-8">
        <span className="shrink-0 rounded-2xl bg-white/95 p-1.5 shadow-lg sm:p-2">{badge}</span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-3xl drop-shadow sm:text-5xl lg:text-6xl">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-on-ink-muted sm:text-base">{subtitle}</p>}
        </div>
        {aside}
      </div>
      {banner && (
        <p className="absolute right-3 top-2 max-w-[70%] truncate text-right text-[10px] text-white/60">
          {banner.caption ? `${banner.caption} · ` : ""}{t.person.photo}:{" "}
          {banner.sourceUrl ? <a href={banner.sourceUrl} rel="noopener nofollow" className="underline-offset-2 hover:underline">{banner.credit ?? "Wikimedia Commons"}</a> : banner.credit}
        </p>
      )}
    </header>
  );
}
