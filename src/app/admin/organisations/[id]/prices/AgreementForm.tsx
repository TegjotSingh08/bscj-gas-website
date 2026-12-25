"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import { bandField, MAX_BANDS, priceField } from "@/lib/pricing/agreement-model";
import { saveDraftAction, type PricesState } from "./actions";

type Band = { key: number; from: string; to: string; price: string };
export type ServiceField = {
  productId: string;
  name: string;
  listPrice: string;
  extraAppliances: string;
  /** What this draft already holds. Empty on a new one: no price is ever suggested. */
  price: string;
  bands: { from: string; to: string; price: string }[];
};

const input = "mt-1 min-h-11 w-full rounded-xl border px-3 text-base";
const label = "block text-sm font-bold";

function Problem({ id, children }: { id: string; children?: string }) {
  return children ? <p id={id} className="mt-1 text-sm font-semibold text-flame-700">{children}</p> : null;
}

/**
 * A draft agreement. One price per service is the form; volume bands are a
 * second step for the few agencies that need them. Fields are controlled, so a
 * refused submission keeps what was typed.
 */
export function AgreementForm({
  organisationId,
  agreementId,
  version,
  initial,
  services,
  today,
}: {
  organisationId: string;
  agreementId: string;
  /** Empty for a new draft. */
  version: string;
  initial: { name: string; effectiveFrom: string; effectiveTo: string; notes: string };
  services: ServiceField[];
  today: string;
}) {
  const [state, action, pending] = useActionState<PricesState, FormData>(saveDraftAction, {});
  const [details, setDetails] = useState(initial);
  const errors = state.errors ?? {};
  const bind = (name: keyof typeof initial) => ({
    id: name,
    name,
    value: details[name],
    onChange: (e: { target: { value: string } }) => setDetails({ ...details, [name]: e.target.value }),
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
    className: input,
  });
  const back = `/admin/organisations/${organisationId}/prices${version ? `/${agreementId}` : ""}`;

  return (
    <form action={action} noValidate className="mt-6 grid gap-6">
      <input type="hidden" name="organisationId" value={organisationId} />
      <input type="hidden" name="agreementId" value={agreementId} />
      <input type="hidden" name="version" value={version} />
      {(state.error || errors.form) && (
        <p role="alert" className="ops-inset px-4 py-3 text-sm font-semibold">{errors.form ?? state.error}</p>
      )}

      <div className="ops-panel grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
        <div className="sm:col-span-2">
          <label htmlFor="name" className={label}>Name of this agreement</label>
          <input type="text" autoComplete="off" {...bind("name")} />
          <p className="ops-muted mt-1 text-xs">For the office only. The agency does not see it.</p>
          <Problem id="name-error">{errors.name}</Problem>
        </div>
        <div>
          <label htmlFor="effectiveFrom" className={label}>First day</label>
          <input type="date" min={today} {...bind("effectiveFrom")} />
          <Problem id="effectiveFrom-error">{errors.effectiveFrom}</Problem>
        </div>
        <div>
          <label htmlFor="effectiveTo" className={label}>Last day (optional)</label>
          <input type="date" min={today} {...bind("effectiveTo")} />
          <p className="ops-muted mt-1 text-xs">Leave blank to run until you end it.</p>
          <Problem id="effectiveTo-error">{errors.effectiveTo}</Problem>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="notes" className={label}>Note (optional)</label>
          <textarea rows={2} {...bind("notes")} className={`${input} py-2`} />
          <Problem id="notes-error">{errors.notes}</Problem>
        </div>
      </div>

      <div className="grid gap-4">
        <h2 className="text-lg font-extrabold">Prices per job</h2>
        {services.map((service) => <Service key={service.productId} service={service} errors={errors} />)}
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className="ops-button" data-variant="primary">{pending ? "Saving…" : "Save draft and check it"}</button>
        <Link href={back} className="ops-button">Cancel</Link>
      </div>
      <p className="ops-muted text-sm">Saving does not change any price. You make it active on the next page.</p>
    </form>
  );
}

function Service({ service, errors }: { service: ServiceField; errors: Record<string, string> }) {
  const [price, setPrice] = useState(service.price);
  const [bands, setBands] = useState<Band[]>(service.bands.map((b, key) => ({ ...b, key })));
  const [byVolume, setByVolume] = useState(service.bands.length > 0);
  const field = priceField(service.productId);
  const set = (key: number, part: "from" | "to" | "price", value: string) => setBands(bands.map((b) => (b.key === key ? { ...b, [part]: value } : b)));
  const add = () => setBands([...bands, { key: Math.max(-1, ...bands.map((b) => b.key)) + 1, from: "", to: "", price: "" }]);

  return (
    <fieldset className="ops-panel min-w-0 p-4 sm:p-5">
      <legend className="sr-only">{service.name}</legend>
      <p className="text-base font-extrabold" aria-hidden="true">{service.name}</p>
      <p className="ops-muted mt-1 text-sm">List price {service.listPrice}. {service.extraAppliances}</p>

      {!byVolume ? (
        <div className="mt-3 max-w-xs">
          <label htmlFor={field} className={label}>Agreed price (£)</label>
          <input
            id={field}
            name={field}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            aria-invalid={errors[field] ? true : undefined}
            aria-describedby={`${field}-hint${errors[field] ? ` ${field}-error` : ""}`}
            className={input}
          />
          <p id={`${field}-hint`} className="ops-muted mt-1 text-xs">Leave blank to charge the list price.</p>
        </div>
      ) : (
        <div className="mt-3 grid gap-3">
          <p className="ops-muted text-sm">
            The price depends on the jobs this agency commits to for the month, recorded on the prices page. With no commitment, or one outside these bands, the list price is charged.
          </p>
          {bands.map((band, row) => {
            const error = errors[`band:${service.productId}:${row}`];
            const cell = (part: "from" | "to" | "price", text: string) => {
              const id = bandField(service.productId, row, part);
              return (
                <div>
                  <label htmlFor={id} className="block text-xs font-semibold">{text}</label>
                  <input id={id} name={id} type="text" inputMode={part === "price" ? "decimal" : "numeric"} autoComplete="off" value={band[part]} onChange={(e) => set(band.key, part, e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? `${field}-${row}-error` : undefined} className={input} />
                </div>
              );
            };
            return (
              <div key={band.key} role="group" aria-label={`Band ${row + 1}`} className="ops-inset p-3">
                <div className="grid grid-cols-3 items-end gap-2">
                  {cell("from", "Jobs from")}
                  {cell("to", "Jobs to")}
                  {cell("price", "Price (£)")}
                </div>
                <Problem id={`${field}-${row}-error`}>{error}</Problem>
                <button type="button" onClick={() => setBands(bands.filter((b) => b.key !== band.key))} className="ops-link mt-1 min-h-11 text-sm">Remove band {row + 1}</button>
              </div>
            );
          })}
          <p className="ops-muted text-xs">Leave &quot;Jobs to&quot; blank on the last band for no upper limit.</p>
          {bands.length < MAX_BANDS && <div><button type="button" onClick={add} className="ops-button">Add a band</button></div>}
        </div>
      )}
      <Problem id={`${field}-error`}>{errors[field]}</Problem>
      <button
        type="button"
        className="ops-link mt-2 min-h-11 text-sm"
        onClick={() => {
          if (!byVolume && bands.length === 0) add();
          setByVolume(!byVolume);
        }}
      >
        {byVolume ? "Use one price instead" : "Price by monthly volume instead"}
        <span className="sr-only"> for {service.name}</span>
      </button>
    </fieldset>
  );
}
