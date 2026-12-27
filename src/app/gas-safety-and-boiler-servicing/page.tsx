import type { Metadata } from "next";
import Link from "next/link";

import { AfterBooking } from "@/components/AfterBooking";
import { CTABand } from "@/components/CTABand";
import { Band, Heading, Hero, requireB2B } from "@/components/b2b/parts";
import { business } from "@/lib/business";
import { bundleSavingFor, products } from "@/lib/booking/products";
import { bookHref } from "@/lib/booking/requested-product";
import { pageOpenGraph } from "@/lib/metadata";
import { JsonLd, breadcrumbSchema, serviceSchema } from "@/lib/schema";

const service = products["boiler-service"];
const bundle = products["cp12-boiler-service"];
const certificate = products.cp12;
const saving = bundleSavingFor(bundle.id);

export const metadata: Metadata = {
  title: `Annual Boiler Service Wolverhampton ${service.priceDisplay}`,
  description: `Annual boiler service in Wolverhampton for a fixed ${service.priceDisplay}, or ${bundle.priceDisplay} with a gas safety certificate in the same visit. Gas Safe registered engineer. Book online.`,
  alternates: { canonical: "/gas-safety-and-boiler-servicing" },
  openGraph: pageOpenGraph("/gas-safety-and-boiler-servicing"),
};

/**
 * Boiler servicing, on its own or with a gas safety check.
 *
 * What the service includes has never been confirmed, so this page gives the
 * price, what is separate, and who to ask. It does not list checks or parts.
 */
export default function ServicesPage() {
  requireB2B();
  return (
    <>
      <Hero
        eyebrow="Annual boiler service, Wolverhampton"
        title={`Your boiler serviced for ${service.priceDisplay}`}
        lede={`A fixed total for one boiler, whatever else in the property runs on gas. Carried out by a Gas Safe registered engineer, and you pay when the work is done.`}
      >
        <div className="action-row mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <Link href={bookHref(service.id)} data-analytics-id="services-book-service" className="inline-flex min-h-14 items-center justify-center rounded-xl bg-flame-500 px-7 py-3 text-center text-base font-bold text-navy-900 transition-colors hover:bg-flame-400">
            Book a boiler service, {service.priceDisplay}
          </Link>
          <Link href={bookHref(bundle.id)} data-analytics-id="services-book-bundle" className="inline-flex min-h-14 items-center justify-center rounded-xl border-2 border-white/70 px-7 py-3 text-center text-base font-bold text-white transition-colors hover:bg-white hover:text-navy-900">
            With a gas safety check, {bundle.priceDisplay}
          </Link>
        </div>
      </Hero>

      <Band>
        <Heading
          title="Need a gas safety certificate as well?"
          lede="They are different jobs. A gas safety check looks at whether your gas appliances are safe, and gives a landlord the certificate they need. A boiler service is maintenance for the boiler. We can do both in one visit."
        />
        <table className="mt-10 w-full max-w-3xl text-left text-base">
          <caption className="sr-only">Prices for each service on its own and for both together</caption>
          <thead className="sr-only">
            <tr><th scope="col">Service</th><th scope="col">Price</th></tr>
          </thead>
          <tbody className="text-navy-900">
            {[service, certificate, bundle].map((product) => (
              <tr key={product.id} className="border-b border-navy-200">
                <th scope="row" className="py-4 pr-4 font-bold">
                  <Link href={bookHref(product.id)} data-analytics-id={`services-${product.id}`} className="py-1 underline decoration-navy-300 underline-offset-4 hover:decoration-flame-500">
                    {product.name}
                  </Link>
                  {product.id === bundle.id && saving && (
                    <span className="mt-1 block text-sm font-semibold text-trust-600">
                      {saving.separateTotalDisplay} booked separately, so you save {saving.savingDisplay}
                    </span>
                  )}
                </th>
                <td className="py-4 text-right text-2xl font-extrabold tracking-tight">{product.priceDisplay}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-6 max-w-3xl text-base leading-relaxed text-navy-700">
          Prices with a certificate cover {certificate.includes}. Each further
          appliance is {certificate.extraApplianceDisplay}. Repairs, replacement
          parts and remedial work are separate, and are agreed with you before
          they are carried out.
        </p>
        <p className="mt-4 text-base text-navy-700">
          A question about the service?{" "}
          <a href={business.phoneHref} data-analytics-id="services-call" className="py-1 font-bold text-flame-700 underline underline-offset-4">Call {business.phoneDisplay}</a>{" "}
          before you book.
        </p>
      </Band>

      <Band tone="tint">
        <Heading title="What happens after you book" />
        <div className="mt-12"><AfterBooking idPrefix="services" /></div>
      </Band>

      <Band narrow>
        <Heading
          title="Servicing for managed properties"
          lede="Letting agents and portfolio landlords can arrange servicing across several properties, with BSCJ contacting the tenants. Portfolio pricing is agreed with you directly."
        />
        <p className="mt-5 text-base">
          <Link href="/letting-agents" className="py-1 font-bold text-flame-700 underline underline-offset-4">For letting agents</Link>
        </p>
      </Band>

      <CTABand
        heading="Ready to book your boiler service?"
        body={`${service.priceTotalDisplay}. Choose a time online and pay after completion.`}
        product={service.id}
      />

      <JsonLd data={serviceSchema} />
      <JsonLd
        data={breadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Boiler servicing", path: "/gas-safety-and-boiler-servicing" },
        ])}
      />
    </>
  );
}
