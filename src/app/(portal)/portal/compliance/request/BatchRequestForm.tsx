"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";

import {
  OFFICE_GAP,
  ROUTE_WORDING,
  componentsOf,
  contactSummary,
  encodeRow,
  officeRouteWording,
  reviewSignature,
  type BatchOutcome,
  type BatchQuote,
  type BatchRow,
  type OpenWork,
} from "@/lib/jobs/batch-request";
import { products, type ProductId } from "@/lib/booking/products";
import { dueWording } from "@/lib/portal/dashboard";
import { Field, Notice, fieldClass, primaryClass } from "../../portfolio/form-parts";
import { requestBatchAction, type BatchState } from "./actions";

/** Set when it is the office asking, for an agency that asked it to. The rules and the prices are the same. */
export type OfficeMode = {
  organisationId: string;
  action: (previous: BatchState, form: FormData) => Promise<BatchState>;
  backHref: string;
};

/** Where the links go, and who is being spoken to. */
type Reader = { jobHref: (id: string) => string; bookHref: ((propertyId: string) => string) | null; elsewhere: string };
const AGENCY: Reader = {
  jobHref: (id) => `/portal/jobs/${id}`,
  bookHref: (id) => `/portal/portfolio/${id}/book`,
  elsewhere: "Please ask BSCJ about this one.",
};
const OFFICE: Reader = { jobHref: (id) => `/admin/jobs/${id}`, bookHref: null, elsewhere: "It belongs to another customer’s record." };

/**
 * Review, submit, and what happened, on one page.
 *
 * Every figure is one the server sent. The browser picks from that grid and adds
 * the chosen rows up; the server works its own prices out again and refuses the
 * whole batch if any row was shown at something else.
 *
 * The visible controls belong to no form (`form={UI_ONLY}`) and are mirrored in
 * hidden fields, because React resets a form's own inputs after an action and
 * would otherwise throw away the choices on a refused submit.
 */

const UI_ONLY = "batch-ui-only";
const money = (pence: number) => `£${(pence / 100).toFixed(2)}`;
const plural = (n: number) => `${n} ${n === 1 ? "property" : "properties"}`;
const linkClass = "font-bold text-navy-900 underline decoration-flame-500 decoration-2 underline-offset-4";
const tapLinkClass = `inline-flex min-h-11 items-center text-sm ${linkClass}`;
const cardClass = "rounded-3xl bg-white p-5 shadow-card ring-1 ring-navy-900/5 sm:p-7";

export function BatchRequestForm({
  batchKey,
  rows,
  quotes,
  maxAppliances,
  today,
  invoicePayer,
  agencyName,
  office,
}: {
  batchKey: string;
  rows: BatchRow[];
  quotes: BatchQuote[];
  maxAppliances: number;
  today: string;
  invoicePayer: "landlord" | "agency";
  agencyName: string;
  office?: OfficeMode;
}) {
  const [state, action, pending] = useActionState<BatchState, FormData>(office?.action ?? requestBatchAction, { phase: "review" });
  const reader = office ? OFFICE : AGENCY;
  const [askedBy, setAskedBy] = useState("");
  const [askedOn, setAskedOn] = useState(today);
  const [productId, setProductId] = useState<ProductId>("cp12");
  const [timing, setTiming] = useState<"asap" | "deadline">("asap");
  const [completeBy, setCompleteBy] = useState("");
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const top = useRef<HTMLDivElement>(null);

  // The answer replaces or sits above a long page, so take the person to it.
  useEffect(() => {
    if (pending || (state.phase === "review" && !state.message && !state.dateError && !state.askedError)) return;
    const invalid = state.dateError ? document.getElementById("completeByDate") : state.askedError ? document.getElementById("askedBy") : null;
    (invalid ?? top.current)?.focus();
  }, [state, pending]);

  const grid = state.quotes ?? quotes;
  const quote = grid.find((q) => q.productId === productId) ?? grid[0];
  const countFor = (id: string) => (quote.appliancePricing ? (counts[id] ?? 1) : 1);
  const priceFor = (id: string) => quote.byAppliances[countFor(id)];

  const settled = new Map((state.outcomes ?? []).map((o) => [o.propertyId, o]));
  const open = rows.filter((row) => !settled.has(row.propertyId));
  const inHand = open.filter((row) => row.openWork[productId]);
  const separate = open.filter((row) => !row.openWork[productId] && row.ownForm);
  const ordinary = open.filter((row) => !row.openWork[productId] && !row.ownForm);
  const chosen = ordinary.filter((row) => !left.has(row.propertyId));

  const retryable = (state.outcomes ?? []).filter((o) => o.retry);
  /*
    After a partial failure every row goes back, not just the ones that failed: the
    server recognises what this key already booked, so the results stay complete.
  */
  const ids = [...(state.outcomes ?? []).map((o) => o.propertyId), ...(state.phase === "review" ? chosen.map((r) => r.propertyId) : [])];
  const paying = state.phase === "done" ? retryable.map((o) => o.propertyId) : chosen.map((r) => r.propertyId);
  const links = chosen.filter((row) => row.contact !== null).length;
  const jobsWord = `${chosen.length} ${chosen.length === 1 ? "job" : "jobs"}`;
  const total = paying.reduce((sum, id) => sum + priceFor(id), 0);

  const hidden = (
    <>
      <input type="hidden" name="batchKey" value={batchKey} />
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="timing" value={timing} />
      <input type="hidden" name="completeByDate" value={completeBy} />
      {ids.map((id) => (
        <input key={id} type="hidden" name="row" value={encodeRow({ propertyId: id, applianceCount: countFor(id), seenPence: priceFor(id) })} />
      ))}
      {office && (
        <>
          <input type="hidden" name="organisationId" value={office.organisationId} />
          <input type="hidden" name="askedBy" value={askedBy} />
          <input type="hidden" name="askedOn" value={askedOn} />
          {rows.filter((row) => ids.includes(row.propertyId)).map((row) => (
            <input key={row.propertyId} type="hidden" name="seen" value={`${row.propertyId}|${reviewSignature(row)}`} />
          ))}
        </>
      )}
    </>
  );

  if (state.phase === "done") {
    return (
      <div ref={top} tabIndex={-1} className="mt-6 space-y-6 focus:outline-none">
        {state.message && <Notice tone="error">{state.message}</Notice>}
        <Results outcomes={state.outcomes ?? []} service={quote.name} reader={reader} />
        {retryable.length > 0 && (
          <form action={action} className={cardClass}>
            {hidden}
            <p className="text-sm text-navy-800">Trying again only books the ones that did not go through. Nothing is booked twice.</p>
            <button type="submit" disabled={pending} className={`${primaryClass} mt-4 w-full sm:w-auto`}>
              {pending ? "Trying again…" : `Try ${plural(retryable.length)} again (${money(total)})`}
            </button>
          </form>
        )}
        <div className="flex flex-wrap gap-x-6">
          <Link href={office ? "/admin/arrange" : "/portal/jobs"} className={tapLinkClass}>{office ? "See visits to arrange" : "See your jobs"}</Link>
          <Link href={office?.backHref ?? "/portal/compliance"} className={tapLinkClass}>Back to renewals</Link>
        </div>
      </div>
    );
  }

  return (
    <form action={action} className="mt-6 space-y-6">
      {hidden}
      <div ref={top} tabIndex={-1} className="focus:outline-none">
        {state.message && <Notice tone="error">{state.message}</Notice>}
      </div>

      {settled.size > 0 && <Results outcomes={[...settled.values()]} service={quote.name} reader={reader} />}

      {office && (
        <section aria-labelledby="asked" className={cardClass}>
          <h2 id="asked" className="text-lg font-extrabold tracking-tight text-navy-900">Who asked for this?</h2>
          <p className="mt-1 text-sm text-navy-700">
            Request this only when somebody at {agencyName} has asked for it. Their name and the day are kept on every job, and yours is kept separately. This records who asked. It does not show that anybody agreed to pay for more than is listed here.
          </p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <Field name="askedBy" label="Name of the person at the agency" required value={askedBy} onValueChange={setAskedBy} error={state.askedError} />
            <Field name="askedOn" label="Day they asked" type="date" required value={askedOn} onValueChange={setAskedOn} />
          </div>
        </section>
      )}

      <section className={cardClass}>
        <fieldset className="min-w-0">
          <legend className="text-lg font-extrabold tracking-tight text-navy-900">Service for every property</legend>
          <div className="mt-3 space-y-2">
            {grid.map((q) => (
              <label key={q.productId} className={choiceClass(productId === q.productId)}>
                <input type="radio" form={UI_ONLY} name="batch-product" value={q.productId} checked={productId === q.productId} onChange={() => setProductId(q.productId)} className="h-5 w-5 shrink-0" />
                <span className="flex-1 text-sm font-bold text-navy-900">
                  {q.name}
                  <span className="block text-xs font-normal text-navy-700">{q.durationMinutes} minutes on site</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="mt-6 min-w-0">
          <legend className="text-lg font-extrabold tracking-tight text-navy-900">Needed by</legend>
          <div className="mt-2">
            {(["asap", "deadline"] as const).map((value) => (
              <label key={value} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-navy-900">
                <input type="radio" form={UI_ONLY} name="batch-timing" value={value} checked={timing === value} onChange={() => setTiming(value)} className="h-5 w-5" />
                {value === "asap" ? "As soon as possible" : "By a particular date"}
              </label>
            ))}
          </div>
          {timing === "deadline" && (
            <div className="mt-2 max-w-xs">
              <Field name="completeByDate" label="Complete by" type="date" required value={completeBy} onValueChange={setCompleteBy} error={state.dateError} />
            </div>
          )}
          <p className="mt-2 text-sm text-navy-700">This applies to every property below. A date is a request, not a confirmed appointment.</p>
        </fieldset>
      </section>

      <section aria-labelledby="ready" className={cardClass}>
        <h2 id="ready" className="text-lg font-extrabold tracking-tight text-navy-900">Ready to request ({chosen.length} of {ordinary.length})</h2>
        {ordinary.length === 0 ? (
          <p className="mt-2 text-sm text-navy-700">None of these properties can be requested here for this service. See below for each one.</p>
        ) : (
          <>
            {quote.appliancePricing && (
              <p className="mt-1 text-sm text-navy-700">
                Every property starts at one gas appliance. Change it where there are more. The certificate covers one boiler and two more; anything beyond that is priced per appliance.
              </p>
            )}
            <ul className="mt-2">
              {ordinary.map((row) => {
                const on = !left.has(row.propertyId);
                return (
                  <li key={row.propertyId} className="border-t border-navy-100 py-4 first:border-t-0">
                    <div className="flex items-start gap-1">
                      <label className="-ml-3 inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
                        <input
                          type="checkbox"
                          form={UI_ONLY}
                          checked={on}
                          onChange={() => setLeft((was) => {
                            const next = new Set(was);
                            if (!next.delete(row.propertyId)) next.add(row.propertyId);
                            return next;
                          })}
                          className="h-5 w-5"
                        />
                        <span className="sr-only">Include {row.address}</span>
                      </label>
                      <div className={`min-w-0 flex-1 sm:flex sm:items-start sm:justify-between sm:gap-6 ${on ? "" : "opacity-60"}`}>
                        <div className="min-w-0 pt-2">
                          <Address row={row} />
                          <p className="mt-1 text-sm text-navy-800">{quote.name} · {dueText(row, productId, today)}</p>
                          <p className="mt-1 text-sm text-navy-800">
                            <span className="[overflow-wrap:anywhere]">Tenant: {row.tenantName ?? "unnamed"}. {office ? officeRouteWording(row.route, row.contact) : ROUTE_WORDING[row.route]}.</span>
                          </p>
                        </div>
                        <div className="mt-3 flex items-end gap-4 sm:mt-0 sm:shrink-0">
                          {quote.appliancePricing && (
                            <label className="text-sm font-bold text-navy-900">
                              Gas appliances
                              <span className="sr-only"> at {row.address}</span>
                              <select
                                form={UI_ONLY}
                                value={countFor(row.propertyId)}
                                onChange={(event) => setCounts((was) => ({ ...was, [row.propertyId]: Number(event.target.value) }))}
                                className={fieldClass}
                              >
                                {Array.from({ length: maxAppliances }, (_, i) => i + 1).map((n) => (
                                  <option key={n} value={n}>{n}</option>
                                ))}
                              </select>
                            </label>
                          )}
                          <p className="ml-auto pb-3 text-lg font-extrabold tabular-nums text-navy-900">{money(priceFor(row.propertyId))}</p>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

      {inHand.length > 0 && (
        <section aria-labelledby="in-hand" className={cardClass}>
          <h2 id="in-hand" className="text-lg font-extrabold tracking-tight text-navy-900">Left out: work already open ({inHand.length})</h2>
          <p className="mt-1 text-sm text-navy-700">An open job already covers this service, or part of it.</p>
          <ul className="mt-2">
            {inHand.map((row) => (
              <li key={row.propertyId} className="border-t border-navy-100 py-3 first:border-t-0">
                <Address row={row} />
                <p className="mt-1 text-sm text-navy-800">{dueText(row, productId, today)}</p>
                <OpenJob open={row.openWork[productId]!} reader={reader} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {separate.length > 0 && (
        <section aria-labelledby="separate" className={cardClass}>
          <h2 id="separate" className="text-lg font-extrabold tracking-tight text-navy-900">{office ? "Something is missing" : "Need their own form"} ({separate.length})</h2>
          <p className="mt-1 text-sm text-navy-700">These are not included in this request.</p>
          <ul className="mt-2">
            {separate.map((row) => (
              <li key={row.propertyId} className="border-t border-navy-100 py-3 first:border-t-0">
                <Address row={row} />
                <p className="mt-1 text-sm text-navy-800">{dueText(row, productId, today)}. {office && row.gap ? OFFICE_GAP[row.gap] : row.ownForm}</p>
                {reader.bookHref && (
                  <Link href={reader.bookHref(row.propertyId)} className={tapLinkClass}>
                    Book this property<span className="sr-only">, {row.address}</span>
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="rounded-3xl bg-navy-900 p-5 text-white shadow-card sm:p-7">
        <div className="flex flex-wrap items-baseline justify-between gap-2" aria-live="polite">
          <span className="text-sm font-bold">Total for {plural(chosen.length)}</span>
          <span className="text-3xl font-black tabular-nums tracking-tight">{money(total)}</span>
        </div>
        <p className="mt-1 text-sm text-white/80">{office ? `The prices ${agencyName} sees in its own portal.` : "Your account prices, calculated by us."} Payment is after completion.</p>
        <p className="mt-1 text-sm text-white/80">
          {office
            ? `Each invoice is addressed to ${invoicePayer === "agency" ? agencyName : "that property’s landlord"}.`
            : invoicePayer === "agency"
            ? `Invoices are addressed to your agency, ${agencyName}, as agreed with BSCJ.`
            : "Each invoice is addressed to that property's landlord, not to your agency, unless BSCJ has agreed otherwise with you before it is issued."}
        </p>
        {chosen.length > 0 && office && (
          <div className="mt-3" aria-live="polite" data-testid="what-happens">
            <p className="text-base font-bold">Pressing the button does both of these:</p>
            <ol className="mt-1 list-decimal pl-5 text-base">
              <li>Creates {chosen.length} {chosen.length === 1 ? "job" : "jobs"} for {quote.name}.</li>
              <li>{links === 0 ? "Sends no links. Nobody chosen can be sent one, so ring them." : `Queues ${links} booking ${links === 1 ? "link" : "links"}, sent within a few minutes. ${contactSummary(chosen.map((row) => row.route))}`}</li>
            </ol>
          </div>
        )}
        {chosen.length > 0 && !office && <p className="mt-3 text-base font-bold" aria-live="polite">{contactSummary(chosen.map((row) => row.route))}</p>}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <button type="submit" disabled={pending || chosen.length === 0} className={primaryClass}>
          {pending ? "Requesting…" : !office ? `Request work for ${plural(chosen.length)}` : links === 0 ? `Create ${jobsWord}, send nothing` : `Create ${jobsWord} and send ${links} ${links === 1 ? "link" : "links"}`}
        </button>
        <Link href={office?.backHref ?? "/portal/compliance"} className={`${tapLinkClass} justify-center px-3`}>Cancel</Link>
      </div>
      {pending && <p role="status" className="text-sm font-semibold text-navy-800">This can take a little while. Please keep the page open.</p>}
    </form>
  );
}

const choiceClass = (on: boolean) =>
  `flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl border-2 p-4 transition-colors ${on ? "border-flame-500 bg-flame-400/10" : "border-sand-200 hover:border-navy-600 hover:bg-navy-50"}`;

/** The dates on file for the service chosen: one, or one for each part of a bundle. */
function dueText(row: BatchRow, productId: ProductId, today: string): string {
  const parts = componentsOf(productId);
  if (parts.length === 1) return row.due[parts[0]] ? `Due ${dueWording(row.due[parts[0]]!, today).replace(" — ", ", ")}` : "No due date on file";
  return parts.map((part) => `${products[part].name}: ${row.due[part] ? `due ${dueWording(row.due[part]!, today).replace(" — ", ", ")}` : "no due date on file"}`).join(". ");
}

function Address({ row }: { row: BatchRow }) {
  return (
    <>
      <p className="break-words text-base font-extrabold text-navy-900">{row.address}, {row.postcode}</p>
      <p className="text-sm text-navy-700">Landlord: {row.landlordName}</p>
    </>
  );
}

function OpenJob({ open, reader }: { open: OpenWork; reader: Reader }) {
  return open.job ? (
    <p className="text-sm text-navy-800">
      {open.state} · <Link href={reader.jobHref(open.job.id)} className={tapLinkClass}>{open.job.reference}</Link>
    </p>
  ) : (
    <p className="mt-1 text-sm text-navy-800">{open.state}. {reader.elsewhere}</p>
  );
}

const GROUPS: { result: BatchOutcome["result"]; title: string }[] = [
  { result: "booked", title: "Requested" },
  { result: "already", title: "Already booked" },
  { result: "not_booked", title: "Not booked" },
];

function Results({ outcomes, service, reader }: { outcomes: BatchOutcome[]; service: string; reader: Reader }) {
  const n = (result: BatchOutcome["result"]) => outcomes.filter((o) => o.result === result).length;
  return (
    <section aria-labelledby="results" className={cardClass}>
      <h2 id="results" className="text-xl font-extrabold tracking-tight text-navy-900">
        {n("booked")} requested, {n("already")} already booked, {n("not_booked")} not booked
      </h2>
      <p className="mt-1 text-sm text-navy-700">{service}. These are requests, not appointments. BSCJ contacts each tenant, and the time appears on the job once it is agreed.</p>
      {GROUPS.map(({ result, title }) => {
        const list = outcomes.filter((o) => o.result === result);
        if (list.length === 0) return null;
        return (
          <div key={result} className="mt-5">
            <h3 className="text-base font-extrabold text-navy-900">{title} ({list.length})</h3>
            <ul>
              {list.map((o) => (
                <li key={o.propertyId} className="border-t border-navy-100 py-3 first:border-t-0">
                  <p className="break-words text-sm font-bold text-navy-900">{o.address ?? "A property you chose"}</p>
                  {o.note && <p className="text-sm text-navy-800">{o.note}</p>}
                  {o.job && <Link href={reader.jobHref(o.job.id)} className={tapLinkClass}>{o.job.reference}</Link>}
                  {o.ownForm && reader.bookHref && (
                    <Link href={reader.bookHref(o.propertyId)} className={tapLinkClass}>
                      Book this property<span className="sr-only">, {o.address}</span>
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
