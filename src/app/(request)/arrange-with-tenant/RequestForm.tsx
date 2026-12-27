"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";

import { ServiceChoice } from "@/components/booking/ServiceChoice";
import { calculatePrice, MAX_APPLIANCES } from "@/lib/booking/pricing";
import { productFor, type ProductId } from "@/lib/booking/products";
import { business, cp12 } from "@/lib/business";
import { requestTenantArrangementAction, type RequestState } from "./actions";

const box = "mt-1.5 w-full rounded-xl border-2 bg-white px-4 py-3 text-base text-navy-900";

/** Everything needed to ask us to arrange a time. It holds no time and confirms nothing. */
export function RequestForm({ submissionKey, initialProduct }: { submissionKey: string; initialProduct: ProductId }) {
  const [state, action, pending] = useActionState<RequestState, FormData>(requestTenantArrangementAction, {});
  const [productId, setProductId] = useState(initialProduct);
  const [appliances, setAppliances] = useState(1);
  const top = useRef<HTMLHeadingElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (state.saved) top.current?.focus();
    else if (state.error) alert.current?.focus();
  }, [state]);

  if (state.saved) {
    const { saved } = state;
    return (
      <section>
        <p className="inline-block rounded-full bg-navy-100 px-3 py-1 text-xs font-bold text-navy-900">Awaiting tenant booking</p>
        <h1 ref={top} tabIndex={-1} className="mt-3 text-2xl font-extrabold text-navy-900 focus:outline-none">We have your request</h1>
        <p className="mt-3 rounded-2xl border-2 border-flame-500 bg-flame-400/10 p-4 text-base font-bold text-navy-900">This is not a confirmed appointment yet. No time has been reserved.</p>
        <dl className="mt-5 divide-y divide-navy-100 rounded-2xl border-2 border-navy-200 bg-white px-5">
          {[["Reference", saved.reference], ["Service", saved.productName], ["Total", saved.total], ["Property", saved.address], ["Tenant", saved.tenantName]].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-6 py-3 text-sm"><dt className="text-navy-700">{label}</dt><dd className="text-right font-bold text-navy-900 [overflow-wrap:anywhere]">{value}</dd></div>
          ))}
        </dl>
        <h2 className="mt-6 text-base font-extrabold text-navy-900">What happens next</h2>
        <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-navy-800">
          <li>We check your request. Your tenant has not been contacted yet.</li>
          <li>We contact your tenant so that they can choose a time.</li>
          <li>We email you when a time is booked. The price is yours to pay, not your tenant’s, and we do not show it to them.</li>
        </ol>
        <p className="mt-5 text-sm leading-relaxed text-navy-800">Please write down the reference. To change or cancel this request, call or WhatsApp <a href={`tel:${business.phone}`} className="font-bold underline">{business.phoneDisplay}</a>.</p>
      </section>
    );
  }

  const product = productFor(productId);
  const total = calculatePrice(appliances, productId).total;
  const errors = state.errors ?? {};
  const field = (name: string, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <div>
      <label htmlFor={name} className="block text-sm font-bold text-navy-900">{label}</label>
      {hint && <p id={`${name}-hint`} className="mt-1 text-xs leading-relaxed text-navy-700">{hint}</p>}
      <input id={name} name={name} aria-invalid={Boolean(errors[name])} aria-describedby={[hint && `${name}-hint`, errors[name] && `${name}-error`].filter(Boolean).join(" ") || undefined} className={`${box} ${errors[name] ? "border-flame-500" : "border-navy-200"}`} {...extra} />
      {errors[name] && <p id={`${name}-error`} className="mt-1 text-sm font-semibold text-flame-700">{errors[name]}</p>}
    </div>
  );
  const tick = (name: string, children: React.ReactNode) => (
    <div>
      <label className={`flex items-start gap-3 rounded-xl border-2 bg-white p-4 text-sm font-semibold leading-relaxed text-navy-900 ${errors[name] ? "border-flame-500" : "border-navy-200"}`}>
        <input type="checkbox" name={name} aria-describedby={errors[name] ? `${name}-error` : undefined} className="mt-0.5 h-5 w-5 shrink-0" />
        <span>{children}</span>
      </label>
      {errors[name] && <p id={`${name}-error`} className="mt-1 text-sm font-semibold text-flame-700">{errors[name]}</p>}
    </div>
  );

  return (
    /* Sent by hand rather than with `action`, which would empty every box after a mistake. */
    <form noValidate onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); startTransition(() => action(data)); }}>
      <h1 className="text-2xl font-extrabold text-navy-900">Ask BSCJ to arrange a time with my tenant</h1>
      <p className="mt-2 text-sm leading-relaxed text-navy-800">Tell us about the property and who lives there. We check your request, then your tenant chooses a time. This does not book an appointment.</p>
      <input type="hidden" name="submissionKey" value={submissionKey} />
      <input type="hidden" name="productId" value={productId} />
      <div aria-hidden="true" className="absolute -left-[9999px]"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>

      {state.error && <p ref={alert} tabIndex={-1} role="alert" className="mt-4 rounded-xl border-2 border-flame-500 bg-flame-400/10 px-4 py-3 text-sm font-semibold text-navy-900">{state.error}</p>}

      <div className="mt-6"><ServiceChoice value={productId} onChange={setProductId} /></div>
      {product.appliancePricing ? (
        <div className="mt-4">
          <label htmlFor="applianceCount" className="block text-sm font-bold text-navy-900">How many gas appliances?</label>
          <select id="applianceCount" name="applianceCount" value={appliances} onChange={(event) => setAppliances(Number(event.target.value))} className={`${box} border-navy-200`}>
            {Array.from({ length: MAX_APPLIANCES }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} {n === 1 ? "appliance" : "appliances"}</option>)}
          </select>
        </div>
      ) : <input type="hidden" name="applianceCount" value={1} />}
      <p className="mt-4 rounded-xl bg-navy-50 px-4 py-3 text-base font-extrabold text-navy-900" aria-live="polite">Total £{total}</p>

      <fieldset className="mt-8 grid gap-4">
        <legend className="mb-3 text-lg font-extrabold text-navy-900">The property</legend>
        {field("houseOrName", "House number or name")}
        {field("street", "Street")}
        {field("postcode", "Postcode", { autoCapitalize: "characters" })}
      </fieldset>
      <fieldset className="mt-8 grid gap-4">
        <legend className="mb-3 text-lg font-extrabold text-navy-900">You</legend>
        {field("landlordName", "Your full name", { autoComplete: "name" }, "We tell your tenant this name, so they know who asked for the visit.")}
        {field("landlordEmail", "Your email", { type: "email", autoComplete: "email" })}
        {field("landlordPhone", "Your mobile", { type: "tel", autoComplete: "tel" })}
      </fieldset>
      <fieldset className="mt-8 grid gap-4">
        <legend className="mb-1 text-lg font-extrabold text-navy-900">Your tenant</legend>
        <p className="text-sm leading-relaxed text-navy-800">Give at least one way to reach them. Please do not include door codes or key details.</p>
        {field("tenantName", "Tenant’s name", { autoComplete: "off" })}
        {field("tenantEmail", "Tenant’s email", { type: "email", autoComplete: "off" }, "With an email address they get a link to choose a time. Without one, we contact them by phone.")}
        {field("tenantPhone", "Tenant’s mobile", { type: "tel", autoComplete: "off" })}
      </fieldset>

      <div className="mt-8 grid gap-3">
        {tick("addressConfirmed", "The property address is correct.")}
        {tick("tenantTold", "I have told my tenant that BSCJ will contact them to arrange this visit, and I am allowed to share their details for that.")}
        {tick("termsAccepted", <>I have read and agree to the <a href="/terms" target="_blank" rel="noopener noreferrer" className="text-flame-600 underline underline-offset-4">Terms &amp; Conditions</a> and have seen the <a href="/privacy" target="_blank" rel="noopener noreferrer" className="text-flame-600 underline underline-offset-4">Privacy Policy</a>.</>)}
        {tick("earlyRequested", <>If my tenant chooses a time inside my 14-day cancellation period, I am asking {business.name} to carry out the {product.workDescription} then. I understand that once the work has been carried out in full I will no longer have the right to cancel it. If I cancel after the work has started but before it is finished, I will pay a proportionate amount for the work already done.</>)}
      </div>
      <p className="mt-5 rounded-xl bg-navy-50 px-4 py-3 text-sm font-semibold leading-relaxed text-navy-900">You are agreeing to pay £{total} for the {product.name}, not your tenant. {cp12.payment}. There is nothing to pay now.</p>
      <button type="submit" disabled={pending} className="mt-4 w-full rounded-xl bg-flame-500 px-6 py-4 text-base font-bold text-white hover:bg-flame-600 disabled:opacity-60">{pending ? "Sending…" : `Send request and agree to pay £${total}`}</button>
    </form>
  );
}
