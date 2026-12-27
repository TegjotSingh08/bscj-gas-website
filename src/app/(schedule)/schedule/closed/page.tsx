import type { Metadata } from "next";
import Link from "next/link";

import { business } from "@/lib/business";

export const metadata: Metadata = { title: "This link has closed" };

/**
 * Where a genuine link that no longer opens anything ends up.
 *
 * It says which of four things happened and nothing else. Anyone can type one of
 * these words into the address and be shown a sentence, which tells them nothing.
 */
const WHY: Record<string, { title: string; detail: string; retry?: boolean }> = {
  expired: { title: "This link has expired", detail: "You can still book with the reference in your message and the postcode of the property.", retry: true },
  cancelled: { title: "This visit has been cancelled", detail: "You do not need to book a time, and nobody will call. If you were not expecting this, call us." },
  arranged: { title: "Your visit is already arranged", detail: "It can no longer be changed online. If you need a different time, call us." },
  finished: { title: "This visit has been done", detail: "There is nothing left to book." },
};
const OTHER = { title: "This link does not work", detail: "You can book with the reference in your message and the postcode of the property.", retry: true };

export default async function ClosedPage({ searchParams }: { searchParams: Promise<{ why?: string | string[] }> }) {
  const { why } = await searchParams;
  const said = typeof why === "string" && Object.hasOwn(WHY, why) ? WHY[why] : OTHER;
  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <div className="rounded-2xl border-2 border-navy-200 bg-white p-6">
        <h1 className="text-xl font-extrabold text-navy-900">{said.title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-navy-700">{said.detail}</p>
        {said.retry && <Link href="/schedule" className="mt-6 block rounded-xl bg-flame-500 px-6 py-4 text-center text-base font-bold text-white hover:bg-flame-600">Enter my reference</Link>}
        <a href={`tel:${business.phone}`} className="mt-4 block rounded-xl border-2 border-navy-300 px-4 py-3 text-center text-sm font-bold text-navy-900">Call {business.phoneDisplay}</a>
      </div>
    </main>
  );
}
