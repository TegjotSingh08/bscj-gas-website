import Link from "next/link";
import { business, cp12 } from "@/lib/business";
import type { ProductId } from "@/lib/booking/products";
import { bookHref } from "@/lib/booking/requested-product";

export function CTABand({
  heading = "Ready to book your gas safety certificate?",
  body,
  product,
}: {
  heading?: string;
  body?: string;
  /** The service the page was about, so the booking page opens on it. */
  product?: ProductId;
}) {
  return (
    <section className="premium-hero -mb-20 py-16 sm:py-20">
      <div className="mx-auto max-w-3xl px-4 text-center">
        <h2 className="text-balance text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
          {heading}
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-navy-100">
          {body ??
            `Fixed ${cp12.priceDisplay} price, ${cp12.payment.toLowerCase()}, and your digital certificate by email.`}
        </p>
        <div className="action-row mt-8 flex flex-col justify-center gap-3 sm:flex-row sm:flex-wrap">
          <Link
            href={bookHref(product)}
            data-analytics-id="ctaband-book"
            className="rounded-xl bg-flame-500 px-8 py-4 text-base font-bold text-navy-900 hover:bg-flame-400"
          >
            Book online
          </Link>
          <a
            href={business.phoneHref}
            data-analytics-id="ctaband-call"
            className="rounded-xl border-2 border-white/30 px-8 py-4 text-base font-bold text-white hover:border-white"
          >
            Call {business.phoneDisplay}
          </a>
          <a
            href={business.whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            data-analytics-id="ctaband-whatsapp"
            className="rounded-xl border-2 border-white/30 px-8 py-4 text-base font-bold text-white hover:border-white"
          >
            WhatsApp
          </a>
        </div>
      </div>
    </section>
  );
}
