import type { ReactNode } from "react";
import Link from "next/link";

import { LinkButton } from "@/components/ui/Button";
import { Pill } from "@/components/ui/Pill";
import { productFor } from "@/lib/booking/products";
import type { DueWorkRow } from "@/lib/compliance/due-work";
import { bucketPill, dueWording, renewalWorkLabel } from "@/lib/portal/dashboard";

/**
 * One certificate renewal as a row: a status stripe, the property and landlord,
 * the date in words, and either the job already covering it or a way to book one.
 * "Already covered" is the service-specific detection `listDueWork` does; this
 * only presents it. Shared by the dashboard and the Renewals page, which adds a tick box.
 */
export function RenewalRow({ row, today, className = "", landlordLabel = false, select }: { row: DueWorkRow; today: string; className?: string; landlordLabel?: boolean; select?: ReactNode }) {
  const pill = bucketPill(row.bucket);
  const service = row.productId ? (productFor(row.productId as never)?.name ?? row.productId) : "Gas safety certificate (CP12)";
  const stripe = row.bucket === "overdue" ? "bg-flame-500" : row.bucket === "in_range" ? "bg-navy-600" : "bg-navy-200";
  const about = (
    <div className="min-w-0">
      <Link href={`/portal/portfolio/${row.propertyId}`} className="text-base [overflow-wrap:anywhere] font-extrabold text-navy-900 hover:text-flame-700">
        {row.houseOrName} {row.street}, {row.postcode}
      </Link>
      <p className="mt-0.5 text-sm text-navy-700">
        {service} · {landlordLabel ? "Landlord: " : ""}
        {row.landlordName}
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-2 text-sm font-semibold text-navy-900">
        <Pill tone={pill.tone}>{pill.label}</Pill>
        {row.dueDate && <span>{dueWording(row.dueDate, today)}</span>}
      </p>
    </div>
  );
  return (
    <li className={`relative flex flex-col gap-3 border-t border-navy-100 py-5 pl-5 first:border-t-0 sm:flex-row sm:items-center sm:justify-between ${className}`}>
      <span aria-hidden className={`absolute bottom-5 left-0 top-5 w-1 rounded-full ${stripe}`} />
      {select ? <div className="flex min-w-0 items-start gap-1">{select}{about}</div> : about}
      <div className="max-w-full sm:shrink-0 sm:text-right">
        {row.jobs.length > 0 ? (
          <ul className="text-sm text-navy-800">
            {row.jobs.map((job) => (
              <li key={job.id}>
                {renewalWorkLabel(job.status)} ·{" "}
                <Link href={`/portal/jobs/${job.id}`} className="font-bold text-navy-900 underline decoration-flame-500 decoration-2 underline-offset-4">
                  {job.reference}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <LinkButton href={`/portal/portfolio/${row.propertyId}/book`} variant={row.bucket === "overdue" ? "primary" : "secondary"} className="min-h-11 w-full px-4 py-2 sm:w-auto">
            Book work
          </LinkButton>
        )}
      </div>
    </li>
  );
}
