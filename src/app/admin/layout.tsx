import type { Metadata } from "next";
import { Geist_Mono, Outfit } from "next/font/google";
import { Suspense } from "react";
import { siteConfig } from "../../../site.config";
import "../[lang]/globals.css";

const outfit = Outfit({ variable: "--font-outfit", subsets: ["latin", "latin-ext"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = { title: `Admin | ${siteConfig.name}`, robots: { index: false, follow: false } };

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${outfit.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">
        {/* Admin pages depend on who is signed in, so they render per request. */}
        <Suspense fallback={<p className="p-6 text-sm text-muted">Loading…</p>}>{children}</Suspense>
      </body>
    </html>
  );
}
