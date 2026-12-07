"use client";

import { useState } from "react";

/** A person's photo that quietly falls back to the given placeholder if the image fails to load. */
export function Photo({ src, srcSet, size, className, fallback }: { src: string; srcSet?: string; size: number; className: string; fallback: React.ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{fallback}</>;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} srcSet={srcSet} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setFailed(true)} className={className} style={{ width: size, height: size }} />
  );
}
