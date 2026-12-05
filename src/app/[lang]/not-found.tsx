import { Suspense } from "react";
import { NotFoundContent } from "@/components/NotFoundContent";

/** Shown inside the site's own header and footer whenever a page calls notFound(). */
export default function NotFound() {
  return <Suspense><NotFoundContent /></Suspense>;
}
