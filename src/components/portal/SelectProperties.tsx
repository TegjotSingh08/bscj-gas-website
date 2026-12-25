"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { BATCH_LIMIT } from "@/lib/jobs/batch-request";

/**
 * Choosing several properties on a page that already lists them.
 *
 * A plain GET form around server-rendered rows: the boxes are ordinary inputs, so
 * it still works before this script loads, and only counting and select-all need it.
 * A property can appear twice on one page (two services due, or the phone and
 * laptop layouts), so its boxes are kept in step and it is counted once.
 */
export function SelectProperties({ children, action = "/portal/compliance/request" }: { children: ReactNode; action?: string }) {
  const form = useRef<HTMLFormElement>(null);
  const [chosen, setChosen] = useState(0);
  const [note, setNote] = useState("");

  const boxes = () => [...(form.current?.querySelectorAll<HTMLInputElement>('input[name="p"]') ?? [])];
  const recount = useCallback(() => {
    const ticked = form.current?.querySelectorAll<HTMLInputElement>('input[name="p"]:checked') ?? [];
    setChosen(new Set([...ticked].map((box) => box.value)).size);
  }, []);

  // Coming back to the page, the browser restores the ticks but not our count.
  useEffect(() => {
    const later = setTimeout(recount, 0);
    window.addEventListener("pageshow", recount);
    return () => {
      clearTimeout(later);
      window.removeEventListener("pageshow", recount);
    };
  }, [recount]);

  function selectAll() {
    const free = [...new Set(boxes().filter((box) => box.dataset.open !== "yes").map((box) => box.value))];
    const skipped = new Set(boxes().filter((box) => box.dataset.open === "yes").map((box) => box.value));
    const take = new Set(free.filter((id) => !skipped.has(id)).slice(0, BATCH_LIMIT));
    const available = free.filter((id) => !skipped.has(id)).length;
    for (const box of boxes()) box.checked = take.has(box.value);
    setNote(
      [
        available > BATCH_LIMIT ? `The first ${BATCH_LIMIT} of ${available} on this page are selected. ${BATCH_LIMIT} is the most in one request.` : "",
        skipped.size > 0 ? `${skipped.size} with open work ${skipped.size === 1 ? "was" : "were"} left out.` : "",
      ].filter(Boolean).join(" "),
    );
    recount();
  }

  function clear() {
    for (const box of boxes()) box.checked = false;
    setNote("");
    recount();
  }

  const over = chosen > BATCH_LIMIT;

  return (
    <form
      ref={form}
      action={action}
      method="get"
      onChange={(event) => {
        const box = event.target as unknown as HTMLInputElement;
        if (box.name !== "p") return;
        for (const other of boxes()) if (other.value === box.value) other.checked = box.checked;
        setNote("");
        recount();
      }}
      onSubmit={(event) => {
        if (chosen > 0 && !over) return;
        event.preventDefault();
        if (chosen === 0) setNote("Tick at least one property first.");
      }}
    >
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button type="button" onClick={selectAll} className={quietButton}>Select all on this page</button>
        {chosen > 0 && <button type="button" onClick={clear} className={quietButton}>Clear</button>}
        <p className="basis-full text-sm text-navy-700 sm:basis-auto">Tick properties to request work for up to {BATCH_LIMIT} at once.</p>
      </div>

      {children}

      {/* It follows the page only once something is ticked, so it never covers a list nobody is choosing from. */}
      <div className={`${chosen > 0 ? "sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 lg:bottom-4" : ""} mt-6 flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-card ring-1 ring-navy-900/15 sm:flex-row sm:items-center sm:justify-between`}>
        <p role="status" className="text-sm font-bold text-navy-900">
          {chosen} {chosen === 1 ? "property" : "properties"} selected.{" "}
          {over && <span className="text-flame-700">The most in one request is {BATCH_LIMIT}. Untick {chosen - BATCH_LIMIT}.</span>}
          {!over && note && <span className="font-semibold text-navy-700">{note}</span>}
        </p>
        <button type="submit" className="min-h-12 shrink-0 rounded-xl bg-flame-500 px-6 py-3 text-sm font-extrabold text-navy-900 transition-colors hover:bg-flame-400 active:bg-flame-600">
          Request work
        </button>
      </div>
    </form>
  );
}

const quietButton = "min-h-11 rounded-xl border border-edge bg-white px-4 py-2 text-sm font-bold text-navy-900 transition-colors hover:border-navy-600 hover:bg-navy-50";

/** One property's tick box. `open` marks one with work already in hand, which select-all passes over. */
export function PropertyTick({ id, label, open }: { id: string; label: string; open: boolean }) {
  return (
    <label className="-ml-2 inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
      <input type="checkbox" name="p" value={id} data-open={open ? "yes" : undefined} className="h-5 w-5" />
      <span className="sr-only">Select {label}</span>
    </label>
  );
}
