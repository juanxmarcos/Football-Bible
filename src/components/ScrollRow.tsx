"use client";

import { useRef } from "react";

/**
 * A row of cards that scrolls sideways. Touch and trackpads scroll it directly; the two arrow buttons are for
 * a mouse, since no scroll bar is drawn. `as` picks the list element so the markup stays a proper list.
 */
export function ScrollRow({ as: Tag = "ul", className = "", previousLabel, nextLabel, tone = "light", children }: {
  as?: "ul" | "ol"; className?: string; previousLabel: string; nextLabel: string; tone?: "light" | "dark"; children: React.ReactNode;
}) {
  const ref = useRef<HTMLUListElement & HTMLOListElement>(null);
  const move = (direction: 1 | -1) => ref.current?.scrollBy({ left: direction * ref.current.clientWidth * 0.8, behavior: "smooth" });
  const button = `hidden h-9 w-9 shrink-0 items-center justify-center rounded-full border text-lg leading-none transition-colors md:flex ${tone === "dark" ? "border-white/25 bg-black/40 text-white hover:bg-black/70" : "border-border bg-surface text-foreground hover:bg-surface-2"}`;
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={() => move(-1)} aria-label={previousLabel} className={button}>‹</button>
      <Tag ref={ref} className={`no-scrollbar min-w-0 flex-1 ${className}`}>{children}</Tag>
      <button type="button" onClick={() => move(1)} aria-label={nextLabel} className={button}>›</button>
    </div>
  );
}
