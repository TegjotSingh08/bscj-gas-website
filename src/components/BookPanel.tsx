import Link from "next/link";

import { cp12 } from "@/lib/business";
import { bundleSavingFor, productList } from "@/lib/booking/products";
import { bookHref } from "@/lib/booking/requested-product";

/**
 * The private customer's way in: the three services, their prices, and one
 * button. It is the only solid white surface in a dark hero, so it is found
 * before anything has been read.
 *
 * Every row opens the booking page on the service it names. Names, prices and
 * the saving come from the product registry, so nothing here can drift from
 * what the booking engine charges.
 */
const ROW_NOTE = {
  cp12: "Up to 3 gas appliances",
  "boiler-service": "One boiler",
  "cp12-boiler-service": "Both in one visit",
} as const;

export function BookPanel({
  idPrefix,
  heading = "Book a gas safety check",
  headingLevel: H = "h2",
}: {
  /** Names the place on the site, for `data-analytics-id`. */
  idPrefix: string;
  heading?: string;
  headingLevel?: "h2" | "h3";
}) {
  return (
    <section
      aria-label="Book online"
      className="book-panel relative rounded-3xl bg-white p-[min(1.25rem,6vw)] sm:p-7"
    >
      <p className="text-sm font-bold text-flame-700">
        Homeowners and private landlords
      </p>
      <H className="mt-1 text-2xl font-extrabold leading-tight tracking-tight text-navy-900">
        {heading}
      </H>

      <ul className="mt-3 divide-y divide-navy-100 border-y border-navy-100 sm:mt-4">
        {productList.map((product) => {
          const saving = bundleSavingFor(product.id);
          return (
            <li key={product.id}>
              <Link
                href={bookHref(product.id)}
                data-analytics-id={`${idPrefix}-${product.id}`}
                className="group flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 py-2 sm:py-2.5"
              >
                <span className="min-w-0 flex-1 basis-[9rem]">
                  <span className="block text-base font-bold leading-snug text-navy-900 underline-offset-4 group-hover:underline">
                    {product.name}
                  </span>
                  <span className="block text-sm leading-snug text-navy-700">
                    {ROW_NOTE[product.id]}
                    {saving && (
                      <span className="font-bold text-trust-600">
                        {" "}
                        · Save {saving.savingDisplay}
                      </span>
                    )}
                  </span>
                </span>
                <span className="text-2xl font-extrabold tracking-tight text-navy-900">
                  {product.priceDisplay}
                </span>
                <span
                  aria-hidden="true"
                  className="text-lg font-bold text-flame-600 transition-transform group-hover:translate-x-0.5"
                >
                  →
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      <Link
        href="/book"
        data-analytics-id={`${idPrefix}-book`}
        className="mt-4 flex min-h-14 items-center justify-center rounded-xl bg-flame-500 px-5 py-3 text-center text-lg font-bold text-navy-900 shadow-[0_10px_28px_-10px_rgba(247,141,9,0.75)] transition-colors hover:bg-flame-400 sm:mt-5"
      >
        Choose a date and time
      </Link>
      <p className="mt-3 text-sm leading-relaxed text-navy-700">
        Fixed totals. No account and no deposit: {cp12.payment.toLowerCase()}.
      </p>
    </section>
  );
}
