import Link from "next/link";

/**
 * The private customer's way in, at the head of the homepage.
 *
 * It is one element, first in the page, and only its shape changes: a compact
 * panel under the header on a phone, a single row across the top of the agency
 * hero on a wide screen. So the order on screen, the order read aloud and the
 * order the Tab key follows are the same at every width, and no link exists
 * twice.
 *
 * No height is set anywhere: larger text makes the panel taller, not tighter.
 */
export function PrivateBooking() {
  return (
    <section
      aria-labelledby="home-private"
      className="private-booking relative rounded-2xl p-[min(1.25rem,5.5vw)] sm:p-6 lg:flex lg:items-center lg:justify-between lg:gap-x-10 lg:px-7 lg:py-4"
    >
      <div className="min-w-0">
        <h2 id="home-private" className="leading-tight tracking-tight lg:flex lg:flex-wrap lg:items-baseline lg:gap-x-3">
          <span className="block text-base font-bold tracking-normal text-flame-400">
            Homeowner or landlord?
          </span>
          <span className="mt-1 block text-balance text-[1.6rem] font-extrabold leading-[1.15] text-white lg:mt-0 lg:text-2xl">
            Book a gas safety check
          </span>
        </h2>
        <p className="mt-2 text-base leading-relaxed text-navy-100 lg:mt-1">
          See prices and choose an appointment. No account needed.
        </p>
      </div>
      <div className="mt-4 flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2 lg:mt-0 lg:shrink-0">
        <Link
          href="/book"
          data-analytics-id="home-book-check"
          className="inline-flex min-h-14 items-center justify-center rounded-xl bg-flame-500 px-7 py-3 text-center text-lg font-bold text-navy-900 shadow-[0_10px_28px_-12px_rgba(247,141,9,0.8)] transition-colors hover:bg-flame-400 lg:bg-white lg:shadow-none lg:hover:bg-navy-100"
        >
          Book online
        </Link>
        <Link
          href="/landlords-and-homeowners"
          data-analytics-id="home-private-services"
          className="inline-flex min-h-11 items-center justify-center py-2 text-center text-base font-semibold text-white underline decoration-white/50 underline-offset-4 hover:decoration-flame-400"
        >
          Boiler servicing and bundles
        </Link>
      </div>
    </section>
  );
}
