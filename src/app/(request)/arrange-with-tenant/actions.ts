"use server";

import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { normaliseLine } from "@/lib/address/format";
import { PostcodesIoProvider } from "@/lib/address/postcodes-io";
import { checkServiceArea } from "@/lib/address/service-area";
import { rateLimit, rateLimits } from "@/lib/booking/rate-limit";
import { calculatePrice } from "@/lib/booking/pricing";
import { productFor } from "@/lib/booking/products";
import { business } from "@/lib/business";
import { tenantRequestsOpen } from "@/lib/config/tenant-requests";
import { createTenantRequest } from "@/lib/jobs/tenant-request";
import { fieldErrors, tenantRequestSchema } from "@/lib/jobs/tenant-request-form";

export type RequestState = {
  saved?: { reference: string; productName: string; total: string; address: string; tenantName: string };
  error?: string;
  errors?: Record<string, string>;
};

const provider = new PostcodesIoProvider();
const CALL = `Call or WhatsApp ${business.phoneDisplay} and we will help.`;

/**
 * Takes a private landlord's request. A public endpoint: anyone can post to it.
 *
 * It saves a request and **contacts nobody**. The tenant hears from us only once
 * a person in the office has read it, so this cannot be used to email a stranger,
 * and the limits here are about the office's time rather than anyone's inbox.
 */
export async function requestTenantArrangementAction(_previous: RequestState, form: FormData): Promise<RequestState> {
  if (!tenantRequestsOpen()) notFound();

  const caller = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const tries = await rateLimit(`tenant-request-try:${caller}`, rateLimits.tenantRequestTry.limit, rateLimits.tenantRequestTry.windowSeconds);
  if (!tries.ok) return { error: `Too many attempts. Wait ten minutes, or call us. ${CALL}` };

  const parsed = tenantRequestSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    const errors = fieldErrors(parsed.error);
    return { errors, error: errors.website || errors.submissionKey ? "Please refresh the page and try again." : "Please check the highlighted answers." };
  }
  const input = parsed.data;

  const found = await provider.lookup(input.postcode);
  if (found.status === "provider_unavailable") return { error: `We could not check the postcode just now. Nothing has been saved. Try again in a few minutes. ${CALL}` };
  if (found.status !== "valid") return { errors: { postcode: "We do not recognise this postcode. Please check it." }, error: "Please check the highlighted answers." };
  if (!checkServiceArea(found.postcode).covered) return { errors: { postcode: "This property is outside the area we take online requests for." }, error: `This property is outside our online area. ${CALL}` };

  /* Counted only for a complete request, so typing mistakes do not use it up. */
  const [mine, everyone] = await Promise.all([
    rateLimit(`tenant-request:${caller}`, rateLimits.tenantRequest.limit, rateLimits.tenantRequest.windowSeconds),
    rateLimit("tenant-request:all", rateLimits.tenantRequestAll.limit, rateLimits.tenantRequestAll.windowSeconds),
  ]);
  if (!mine.ok || !everyone.ok) return { error: `We cannot take any more online requests just now. Nothing has been saved. ${CALL}` };

  const address = { houseOrName: normaliseLine(input.houseOrName), street: normaliseLine(input.street), town: found.postcode.areaName, postcode: found.postcode.postcode };
  const result = await createTenantRequest(input, address);
  if (result.status === "covered") return { error: `You already have an open request for this service at this property, so we have not made another. ${CALL}` };
  if (result.status === "unavailable") return { error: `Your request could not be saved. Nobody has been contacted. Try again, or call us. ${CALL}` };

  return {
    saved: {
      reference: result.reference,
      productName: productFor(input.productId).name,
      total: `£${calculatePrice(input.applianceCount, input.productId).total}`,
      address: `${address.houseOrName} ${address.street}, ${address.postcode}`,
      tenantName: input.tenantName,
    },
  };
}
