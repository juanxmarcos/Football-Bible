import Link from "next/link";
import { siteConfig } from "../../site.config";

export type Crumb = { name: string; href: string };

/** Visible breadcrumb trail plus the matching BreadcrumbList structured data. */
export function Breadcrumbs({ items, tone = "light" }: { items: Crumb[]; tone?: "light" | "dark" }) {
  const dark = tone === "dark";
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({ "@type": "ListItem", position: i + 1, name: item.name, item: `${siteConfig.url}${item.href}` })),
  };
  return (
    <nav aria-label="Breadcrumb" className={`mb-3 text-xs ${dark ? "text-white/75 [text-shadow:0_1px_4px_rgb(0_0_0/0.6)]" : "text-muted"}`}>
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {items.map((item, i) => (
          <li key={item.href} className="flex items-center gap-1.5">
            {i > 0 && <span aria-hidden="true">/</span>}
            {i < items.length - 1 ? (
              <Link href={item.href} className={`hover:underline ${dark ? "hover:text-white" : "hover:text-foreground"}`}>{item.name}</Link>
            ) : (
              <span aria-current="page" className={dark ? "text-white" : "text-foreground"}>{item.name}</span>
            )}
          </li>
        ))}
      </ol>
      <JsonLd data={jsonLd} />
    </nav>
  );
}

export function JsonLd({ data }: { data: unknown }) {
  // "<" is escaped so the JSON can never close the script tag.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
