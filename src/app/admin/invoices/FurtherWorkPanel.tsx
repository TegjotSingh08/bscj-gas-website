"use client";

import Link from "next/link";
import { useActionState } from "react";

import { formatPence } from "@/lib/invoices/model";
import { addFurtherWorkAction, removeFurtherWorkAction, type ActionState } from "./actions";

export type FurtherWorkRow = {
  id: string;
  jobId: string;
  description: string;
  /** Null when nothing may be charged for it. */
  pence: number | null;
  /** Who approved it and when it was done, or why it is not on the invoice. */
  detail: string;
};

/**
 * Further work and this invoice: what is on it and on whose say-so, and what is not and why. On a draft, an item can
 * be put on or taken off whole; its amount is the one that was approved and is not typed anywhere.
 */
export function FurtherWorkPanel({
  invoiceId,
  draft,
  on,
  leftOff,
  notCharged,
  servicePence,
  furtherWorkPence,
  totalPence,
}: {
  invoiceId: string;
  draft: boolean;
  on: FurtherWorkRow[];
  /** Approved and done, but not on this invoice. */
  leftOff: FurtherWorkRow[];
  notCharged: FurtherWorkRow[];
  servicePence: number;
  furtherWorkPence: number;
  totalPence: number;
}) {
  return (
    <section data-testid="further-work-billing" className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
      <h2 className="text-sm font-extrabold text-navy-900">Further work</h2>

      {on.length > 0 && (
        <>
          <h3 className="mt-3 text-xs font-bold uppercase tracking-wide text-navy-600">On this invoice</h3>
          <ul className="divide-y divide-navy-100">
            {on.map((row) => (
              <Item key={row.id} row={row}>
                {draft && <Change invoiceId={invoiceId} row={row} action={removeFurtherWorkAction} label="Take off this draft" busy="Taking off…" />}
              </Item>
            ))}
          </ul>
        </>
      )}

      {leftOff.length > 0 && (
        <>
          <h3 className="mt-3 text-xs font-bold uppercase tracking-wide text-navy-600">Approved and done, not on this invoice</h3>
          {draft && (
            <p className="mt-1 text-sm text-navy-700">
              Before adding one, check that nobody has already typed a charge for it into a line above.
            </p>
          )}
          <ul className="divide-y divide-navy-100">
            {leftOff.map((row) => (
              <Item key={row.id} row={row}>
                {draft && <Change invoiceId={invoiceId} row={row} action={addFurtherWorkAction} label="Add approved further work" busy="Adding…" />}
              </Item>
            ))}
          </ul>
        </>
      )}

      {notCharged.length > 0 && (
        <>
          <h3 className="mt-3 text-xs font-bold uppercase tracking-wide text-navy-600">Not charged here</h3>
          <ul className="divide-y divide-navy-100">
            {notCharged.map((row) => <Item key={row.id} row={row} />)}
          </ul>
        </>
      )}

      {on.length > 0 && (
        <dl className="mt-3 border-t-2 border-navy-100 pt-3 text-sm text-navy-900">
          <Sum label="Booked service and other lines" pence={servicePence} />
          <Sum label="Approved further work" pence={furtherWorkPence} />
          <Sum label="Invoice total" pence={totalPence} strong />
        </dl>
      )}
    </section>
  );
}

function Sum({ label, pence, strong }: { label: string; pence: number; strong?: boolean }) {
  return (
    <div className={`flex flex-wrap justify-between gap-x-3 py-0.5 ${strong ? "font-extrabold" : ""}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{formatPence(pence)}</dd>
    </div>
  );
}

function Item({ row, children }: { row: FurtherWorkRow; children?: React.ReactNode }) {
  return (
    <li className="py-3">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-sm font-bold text-navy-900 [overflow-wrap:anywhere]">{row.description}</p>
        {row.pence !== null && <p className="shrink-0 text-sm font-bold tabular-nums text-navy-900">{formatPence(row.pence)}</p>}
      </div>
      <p className="mt-1 text-sm text-navy-700 [overflow-wrap:anywhere]">{row.detail}</p>
      <div className="flex flex-wrap items-center gap-x-4">
        <Link href={`/admin/jobs/${row.jobId}#further-work`} className="inline-flex min-h-11 items-center text-sm font-bold text-navy-900 underline">
          Open job
        </Link>
        {children}
      </div>
    </li>
  );
}

function Change({
  invoiceId,
  row,
  action: change,
  label,
  busy,
}: {
  invoiceId: string;
  row: FurtherWorkRow;
  action: (previous: ActionState, form: FormData) => Promise<ActionState>;
  label: string;
  busy: string;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(change, {});
  return (
    <form action={action}>
      <input type="hidden" name="invoiceId" value={invoiceId} />
      <input type="hidden" name="remedialId" value={row.id} />
      <button
        type="submit"
        disabled={pending}
        aria-label={`${label}: ${row.description}`}
        className="min-h-11 text-sm font-bold text-flame-700 hover:underline disabled:opacity-60"
      >
        {pending ? busy : label}
      </button>
      {state.error && <p role="alert" className="text-sm font-semibold text-flame-700">{state.error}</p>}
    </form>
  );
}
