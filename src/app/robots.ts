import type { MetadataRoute } from "next";
import { siteConfig } from "../../site.config";
import { generateSitemaps } from "./sitemap";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const sitemaps = await generateSitemaps();
  return { rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/admin"] }, sitemap: sitemaps.map((s) => `${siteConfig.url}/sitemap/${s.id}.xml`) };
}
