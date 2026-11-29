"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A sideways-scrolling row that **says when there is more**.
 *
 * On a phone a row of chips or steps simply stops at the edge of the screen, and nothing suggests the rest exists.
 * This shows an arrow button on whichever side has hidden options (it also moves the row, so it works with a tap or
 * the keyboard), shows nothing when everything fits, and brings the current item into view when it changes.
 */
export function ScrollCue({ children, label, className = "", currentKey }: { children: ReactNode; label: string; className?: string; currentKey?: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setMore((was) => (was.left === left && was.right === right ? was : { left, right }));
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [measure]);

  // Keep the selected step or view visible, without moving the page vertically.
  useEffect(() => {
    const el = scroller.current;
    const current = el?.querySelector<HTMLElement>("[aria-current]");
    if (!el || !current) return;
    const box = el.getBoundingClientRect();
    const item = current.getBoundingClientRect();
    if (item.left < box.left + 40 || item.right > box.right - 40) {
      el.scrollLeft += item.left - box.left - (box.width - item.width) / 2;
    }
    measure();
  }, [currentKey, measure]);

  const move = (direction: 1 | -1) => scroller.current?.scrollBy({ left: direction * scroller.current.clientWidth * 0.7, behavior: "smooth" });
  const arrow =
    "absolute top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border-2 border-navy-900 bg-white text-xl font-extrabold leading-none text-navy-900 shadow-md";

  return (
    <div className={`relative ${className}`}>
      <div ref={scroller} className="overflow-x-auto px-4">
        {children}
      </div>
      {more.left && (
        <button type="button" className={`${arrow} left-0.5`} onClick={() => move(-1)} aria-label={`Show earlier ${label}`}>
          ‹
        </button>
      )}
      {more.right && (
        <button type="button" className={`${arrow} right-0.5`} onClick={() => move(1)} aria-label={`Show more ${label}`}>
          ›
        </button>
      )}
    </div>
  );
}
