import {
  availability,
  business,
  cp12,
  legal,
  serviceAreas,
} from "./business";
import { productList } from "./booking/products";
import { bookHref } from "./booking/requested-product";
import { faqs } from "./faqs";

/**
 * Structured data. Every value traces back to docs/business-details.md.
 * No aggregateRating or review markup — there are no verified reviews yet, and
 * inventing them would breach both Google's guidelines and the project rules.
 */

export const localBusinessSchema = {
  "@context": "https://schema.org",
  "@type": "HVACBusiness",
  "@id": `${business.url}/#business`,
  name: business.name,
  legalName: business.legalName,
  url: business.url,
  telephone: `+44${business.phone.slice(1)}`,
  email: business.emailGeneral,
  description: `Fixed-price ${cp12.priceDisplay} gas safety certificates (CP12) in Wolverhampton and the surrounding area, carried out by a Gas Safe registered engineer.`,
  /*
    `areaServed` says where work is carried out. No `address` is published: the company's registered office is in
    London and is not premises customers deal with, and no trading premises has been confirmed. The registered office
    is stated, as such, on the site's legal pages.
  */
  areaServed: serviceAreas.map((area) => ({
    "@type": "City",
    name: area,
  })),
  identifier: legal.companyNumber
    ? {
        "@type": "PropertyValue",
        name: "Companies House company number",
        value: legal.companyNumber,
      }
    : undefined,
  openingHoursSpecification: [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Sunday",
      ],
      opens: "10:00",
      closes: "20:00",
    },
  ],
  // No `hasCredential`: no registration has been confirmed as this company's own.
  // No `employee` Person node: the engineer's name is not published anywhere
  // customer-facing, and structured data is published content.
} as const;

export const serviceSchema = {
  "@context": "https://schema.org",
  "@type": "Service",
  name: "Gas Safety Certificate (CP12) Wolverhampton",
  serviceType: "Landlord Gas Safety Record (CP12)",
  provider: { "@id": `${business.url}/#business` },
  areaServed: serviceAreas.map((area) => ({ "@type": "City", name: area })),
  /*
    Both bookable services, built from the same registry the booking engine
    prices from — so a published offer cannot drift from what a customer is
    actually charged.

    The bundle's description says only what has been confirmed: a CP12 plus an
    annual boiler service. Nothing here describes what that service includes,
    because nothing about that has been specified.
  */
  offers: productList.map((product) => ({
    "@type": "Offer",
    name: product.name,
    price: product.price,
    priceCurrency: "GBP",
    availability: "https://schema.org/InStock",
    description: product.appliancePricing
      ? `Fixed total price covering ${product.includes}. Additional appliances ${product.extraApplianceDisplay} each.`
      : `Fixed total price covering ${product.includes}.`,
    url: `${business.url}${bookHref(product.id)}`,
    priceSpecification: {
      "@type": "PriceSpecification",
      price: product.price,
      priceCurrency: "GBP",
    },
  })),
} as const;

export const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqs.map((faq) => ({
    "@type": "Question",
    name: faq.question,
    acceptedAnswer: { "@type": "Answer", text: faq.answer },
  })),
} as const;

export function breadcrumbSchema(
  items: { name: string; path: string }[],
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: `${business.url}${item.path}`,
    })),
  };
}

/**
 * Renders a JSON-LD block.
 *
 * Every value here originates in developer-authored constants, so nothing
 * customer-supplied reaches it. The `<` escaping is belt and braces: a literal
 * `</script>` inside a JSON string would otherwise close the tag early, and
 * this is the one place in the codebase that writes raw HTML.
 */
export function JsonLd({ data }: { data: object }) {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}

export const openingHoursText = `${availability.workingDays}, ${availability.workingHours}`;
