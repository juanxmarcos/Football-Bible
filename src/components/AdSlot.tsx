import { siteConfig } from "../../site.config";
import { getDictionary, type Locale } from "@/lib/i18n";

/**
 * Empty placeholder for a future ad. Each placement reserves its final size so that
 * dropping in an ad network later causes no layout shift.
 *  - "leaderboard": 320x50 on phones, 728x90 from tablet up.
 *  - "rectangle": 300x250, phones and tablets only (in-content).
 *  - "sidebar": 300x600, desktop only.
 */
const PLACEMENTS = {
  leaderboard: "mx-auto h-[50px] w-[320px] md:h-[90px] md:w-[728px]",
  rectangle: "mx-auto h-[250px] w-[300px] lg:hidden",
  sidebar: "hidden h-[600px] w-[300px] lg:block",
} as const;

export function AdSlot({ placement, locale }: { placement: keyof typeof PLACEMENTS; locale: Locale }) {
  // No ad to show: draw nothing rather than an empty frame.
  if (!siteConfig.ads.enabled) return null;
  const t = getDictionary(locale);
  return (
    <div
      data-ad-slot={placement}
      aria-hidden="true"
      className={`${PLACEMENTS[placement]} flex shrink-0 items-center justify-center rounded-2xl border border-dashed border-border text-[10px] uppercase tracking-widest text-muted/60`}
    >
      {t.common.advertisement}
    </div>
  );
}
