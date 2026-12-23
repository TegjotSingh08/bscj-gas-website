import { cp12 } from "@/lib/business";

/**
 * Only verified facts from docs/business-details.md appear here.
 * There are no customer reviews yet, so no ratings are shown anywhere.
 *
 * No years of experience: nobody has confirmed whose they would be.
 *
 * No insurance claim: "Fully insured" was recorded before BSCJ SOLUTIONS LTD
 * became the contracting business, and cover in its name is not yet confirmed.
 */
const trustPoints = [
  {
    title: "Gas Safe registered engineer",
    detail: "Ask to see the ID card",
  },
  {
    title: "Digital certificate",
    detail: "Emailed to you, no extra cost",
  },
  {
    title: "Family-run business",
    detail: "Local to Wolverhampton",
  },
  {
    title: `Fixed ${cp12.priceTotalDisplay}`,
    detail: "Pay after completion",
  },
];

export function TrustRow() {
  return (
    <ul className="grid grid-pairs gap-3 lg:grid-cols-4">
      {trustPoints.map((point) => (
        <li
          key={point.title}
          className="rounded-xl border border-navy-100 bg-white px-4 py-3 text-center shadow-sm"
        >
          <p className="text-sm font-bold text-navy-900">{point.title}</p>
          <p className="mt-0.5 text-xs text-navy-600">{point.detail}</p>
        </li>
      ))}
    </ul>
  );
}
