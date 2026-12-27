import { z } from "zod";

import { emailProblemMessage, normaliseEmail, normaliseUkMobile, phoneProblemMessage } from "@/lib/booking/contact";
import { MAX_APPLIANCES } from "@/lib/booking/pricing";
import { PRODUCT_IDS } from "@/lib/booking/products";

/**
 * What a private landlord fills in to have BSCJ arrange a time with their tenant. Pure.
 *
 * It names a service, never a price. It has no notes box on purpose: that is
 * where key-safe codes would end up, and this request is made by a stranger.
 */

const line = (min: number, max: number, message: string) => z.string().trim().min(min, message).max(max, "That is too long.");

const email = z.string().trim().transform((value, ctx) => {
  const result = normaliseEmail(value);
  if (result.ok) return result.email;
  ctx.addIssue({ code: "custom", message: emailProblemMessage(result.reason) });
  return z.NEVER;
});
const mobile = z.string().trim().transform((value, ctx) => {
  const result = normaliseUkMobile(value);
  if (result.ok) return result.e164;
  ctx.addIssue({ code: "custom", message: phoneProblemMessage(result.reason) });
  return z.NEVER;
});
const blank = z.string().trim().length(0).transform(() => null);
const ticked = (message: string) => z.literal("on", { message });

export const tenantRequestSchema = z
  .object({
    submissionKey: z.uuid("Please refresh the page and try again."),
    productId: z.enum(PRODUCT_IDS, { message: "Please choose a service." }),
    applianceCount: z.coerce.number().int("Please choose a number of appliances.").min(1, "There must be at least one appliance.").max(MAX_APPLIANCES, `Please call us for more than ${MAX_APPLIANCES} appliances.`),
    houseOrName: line(1, 60, "Please enter the house number or property name."),
    street: line(2, 120, "Please enter the street."),
    postcode: line(5, 10, "Please enter the postcode."),
    landlordName: line(2, 80, "Please enter your full name."),
    landlordEmail: email,
    landlordPhone: mobile,
    tenantName: line(2, 80, "Please enter your tenant’s name."),
    tenantEmail: z.union([blank, email]),
    tenantPhone: z.union([blank, mobile]),
    addressConfirmed: ticked("Please confirm the property address is correct."),
    tenantTold: ticked("Please confirm that your tenant knows we will contact them."),
    termsAccepted: ticked("Please read and accept the Terms & Conditions."),
    earlyRequested: ticked("Please confirm that we may visit within 14 days if your tenant chooses a time that soon."),
    /** Honeypot. A person never sees it. */
    website: z.string().max(0).optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.tenantEmail && !value.tenantPhone) {
      ctx.addIssue({ code: "custom", path: ["tenantEmail"], message: "Please give an email address or a mobile number for your tenant." });
    }
    if (value.tenantEmail && value.tenantEmail === value.landlordEmail) {
      ctx.addIssue({ code: "custom", path: ["tenantEmail"], message: "This is your own email address. Please enter your tenant’s, or leave it blank." });
    }
    if (value.tenantPhone && value.tenantPhone === value.landlordPhone) {
      ctx.addIssue({ code: "custom", path: ["tenantPhone"], message: "This is your own number. Please enter your tenant’s, or leave it blank." });
    }
  });

export type TenantRequestInput = z.output<typeof tenantRequestSchema>;

/** The same rules for the office correcting them. */
export const requestTenantSchema = z
  .object({ name: line(2, 80, "Enter the tenant’s name."), email: z.union([blank, email]), phone: z.union([blank, mobile]) })
  .refine((value) => value.email || value.phone, { path: ["email"], message: "Enter an email address or a mobile number." });

/** The first message for each field, for showing beside it. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "form");
    /* A union reports its branches together. The last is the one that explains what is wrong with a filled-in box. */
    const nested = issue.code === "invalid_union" ? issue.errors.at(-1)?.[0]?.message : undefined;
    errors[field] ??= nested ?? issue.message;
  }
  return errors;
}
