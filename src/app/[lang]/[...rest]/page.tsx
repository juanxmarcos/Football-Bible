import { notFound } from "next/navigation";

/** Any address under a language that no page answers gets the site's own not-found page, not the framework's bare one. */
export function generateStaticParams() {
  return [{ lang: "en", rest: ["not-found"] }];
}

export default function CatchAll() {
  notFound();
}
