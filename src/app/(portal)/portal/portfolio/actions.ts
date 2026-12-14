"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { declareOccupancy } from "@/lib/access/service";
import { requireAgent, requireCapability } from "@/lib/auth/session";
import {
  createLandlord,
  createProperty,
  reassignJobTenant,
  replaceTenancy,
  setCompliancePosition,
  setTenantChannel,
  updateTenancyContact,
  updateLandlord,
  updateProperty,
} from "@/lib/portfolio/mutations";
import {
  parseCompliance,
  parseLandlord,
  parseProperty,
  parseTenancy,
  type FieldErrors,
} from "@/lib/portfolio/validation";

/**
 * Portfolio mutations.
 *
 * A server action is a public HTTP endpoint with a generated name; that only a
 * portal page renders a form pointing at it protects nothing. So **every
 * action starts with `requireAgent()`**, against a verified session, before it
 * reads a single field — and the organisation it returns is the only one any
 * of them ever writes.
 *
 * **No action reads an organisation id from the form.** There is no hidden
 * field for it and no parser that would accept one. Ids that *do* arrive from
 * the client — a landlord, a property — are untrusted, and the mutation layer
 * uses them in a `WHERE` next to the session's organisation, so one belonging
 * to another agency matches nothing and comes back as `not_found`.
 */

export type ActionState = { errors?: FieldErrors; message?: string };

export async function createPropertyAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAgent();
  requireCapability(session, "portfolio:write");

  const property = parseProperty(form);
  const tenancy = parseTenancy(form);
  const compliance = parseCompliance(form);

  // An existing landlord is chosen by id; a new one arrives as fields. Which
  // of the two it is decides what is validated, so both paths are checked.
  const landlordId = String(form.get("landlordId") ?? "").trim();
  const landlord = landlordId ? null : parseLandlord(form);

  const errors: FieldErrors = {
    ...(property.ok ? {} : property.errors),
    ...(tenancy.ok ? {} : tenancy.errors),
    ...(compliance.ok ? {} : compliance.errors),
    ...(landlord && !landlord.ok ? landlord.errors : {}),
  };
  if (Object.keys(errors).length > 0) return { errors };
  if (!property.ok || !tenancy.ok || !compliance.ok) return { errors };

  const result = await createProperty(
    session.organisationId,
    {
      landlordId: landlordId || undefined,
      newLandlord: landlord?.ok ? landlord.value : undefined,
      property: property.value,
      tenancy: tenancy.value,
      compliance: compliance.value,
    },
    session.user.id,
  );

  if (result.status === "duplicate") {
    return {
      errors: {
        houseOrName:
          "That address is already in your portfolio. Open it from the list instead.",
      },
    };
  }
  if (result.status === "not_found") {
    return { message: "That landlord could not be found." };
  }
  if (result.status !== "ok") {
    return { message: "That property could not be saved." };
  }

  revalidatePath("/portal/portfolio");
  redirect(`/portal/portfolio/${result.value}`);
}

export async function updatePropertyAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAgent();
  requireCapability(session, "portfolio:write");

  const propertyId = String(form.get("propertyId") ?? "");
  const parsed = parseProperty(form);
  if (!parsed.ok) return { errors: parsed.errors };

  const result = await updateProperty(
    session.organisationId,
    propertyId,
    parsed.value,
    session.user.id,
  );

  if (result.status === "duplicate") {
    return { errors: { houseOrName: "That address is already in your portfolio." } };
  }
  // "Not yours" and "no such property" are the same answer, deliberately.
  if (result.status === "not_found") return { message: "Not found." };
  if (result.status !== "ok") return { message: "That change could not be saved." };

  revalidatePath(`/portal/portfolio/${propertyId}`);
  return { message: "Saved." };
}

export async function replaceTenancyAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAgent();
  requireCapability(session, "portfolio:write");

  const propertyId = String(form.get("propertyId") ?? "");
  const parsed = parseTenancy(form);
  if (!parsed.ok) return { errors: parsed.errors };

  const result = await replaceTenancy(
    session.organisationId,
    propertyId,
    parsed.value,
    session.user.id,
  );

  if (result.status === "not_found") return { message: "Not found." };
  if (result.status !== "ok") {
    return { message: "That tenancy could not be saved." };
  }

  revalidatePath(`/portal/portfolio/${propertyId}`);
  return {
    message: parsed.value
      ? "New tenancy recorded. The previous one has been kept."
      : "Tenancy ended. The record has been kept.",
  };
}

/**
 * Correcting the **same** tenant's details, in place (an email that was wrong,
 * a new mobile). The tenancy keeps its identity, so work booked against it and
 * messages waiting for it read the corrected value. A *different* person moving
 * in is `replaceTenancyAction`.
 */
export async function updateTenantContactAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAgent();
  requireCapability(session, "portfolio:write");

  const propertyId = String(form.get("propertyId") ?? "");
  const tenancyId = String(form.get("tenancyId") ?? "");
  const expected = String(form.get("expectedUpdatedAt") ?? "");

  const parsed = parseTenancy(form);
  if (!parsed.ok) return { errors: parsed.errors };
  if (!parsed.value) {
    return {
      message:
        "Leave nothing blank here. To record that the property is now empty, use “Change tenant”.",
    };
  }

  const result = await updateTenancyContact(
    session.organisationId,
    propertyId,
    tenancyId,
    parsed.value,
    expected,
    session.user.id,
  );

  if (result.status === "stale") {
    return {
      message:
        "These details changed (or the tenant was replaced) since you opened this form. Reload the page and check before editing again.",
    };
  }
  if (result.status === "empty") {
    return { message: "Leave nothing blank here. To record that the property is now empty, use “Change tenant”." };
  }
  if (result.status === "not_found") return { message: "Not found." };
  if (result.status !== "ok") return { message: "That could not be saved." };

  revalidatePath(`/portal/portfolio/${propertyId}`);
  revalidatePath("/portal/jobs");
  return {
    message:
      result.value.changed.length === 0
        ? "Nothing was different."
        : "Saved. Work already booked for this tenant, and messages still waiting for them, now use these details.",
  };
}

/**
 * Giving one job to the property's current tenant, after the tenant was
 * replaced. One job, one explicit click; nothing moves by itself.
 */
export async function reassignJobTenantAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAgent();
  requireCapability(session, "portfolio:write");

  const jobId = String(form.get("jobId") ?? "");
  const result = await reassignJobTenant(
    session.organisationId,
    jobId,
    session.user.id,
  );

  if (result.status === "not_found") return { message: "Not found." };
  if (result.status === "not_eligible") {
    return { message: "This job is already under way or finished, so its tenant cannot be changed here." };
  }
  if (result.status === "no_current_tenant") {
    return { message: "There is no current tenant on the property. Add one first, or cancel this job." };
  }
  if (result.status === "already_current") return { message: "This job already belongs to the current tenant." };
  if (result.status === "conflict") {
    return { message: "Something changed while you were doing that. Reload the page and look again." };
  }
  if (result.status !== "ok") return { message: "That could not be saved." };

  revalidatePath(`/portal/jobs/${jobId}`);
  return {
    message: result.value.hadAppointment
      ? "Done. The appointment is still in the diary — check it with the new tenant. Links sent to the previous tenant no longer work."
      : "Done. The new tenant now has this job; links sent to the previous tenant no longer work.",
  };
}

export async function setComplianceAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAgent();
  requireCapability(session, "portfolio:write");

  const propertyId = String(form.get("propertyId") ?? "");
  const parsed = parseCompliance(form);
  if (!parsed.ok) return { errors: parsed.errors };
  if (!parsed.value) {
    return { errors: { certificateExpiry: "Enter the expiry date." } };
  }

  const result = await setCompliancePosition(
    session.organisationId,
    propertyId,
    parsed.value,
    session.user.id,
  );

  if (result.status === "not_found") return { message: "Not found." };
  if (result.status !== "ok") return { message: "That date could not be saved." };

  revalidatePath(`/portal/portfolio/${propertyId}`);
  return { message: "Certificate date recorded." };
}

export async function createLandlordAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAgent();
  requireCapability(session, "portfolio:write");

  const parsed = parseLandlord(form);
  if (!parsed.ok) return { errors: parsed.errors };

  const result = await createLandlord(
    session.organisationId,
    parsed.value,
    session.user.id,
  );

  if (result.status === "duplicate") {
    return {
      errors: {
        email: "You already have a landlord with that email address.",
      },
    };
  }
  if (result.status !== "ok") return { message: "That landlord could not be saved." };

  revalidatePath("/portal/landlords");
  redirect(`/portal/landlords/${result.value}`);
}

export async function updateLandlordAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAgent();
  requireCapability(session, "portfolio:write");

  const landlordId = String(form.get("landlordId") ?? "");
  const parsed = parseLandlord(form);
  if (!parsed.ok) return { errors: parsed.errors };

  const result = await updateLandlord(
    session.organisationId,
    landlordId,
    parsed.value,
    session.user.id,
  );

  if (result.status === "not_found") return { message: "Not found." };
  if (result.status !== "ok") return { message: "That change could not be saved." };

  revalidatePath(`/portal/landlords/${landlordId}`);
  return { message: "Saved." };
}

/**
 * The agency's statement about occupancy.
 *
 * Declaring a property vacant while a tenant is on file does nothing unless the
 * agency also says the tenant has moved out; that ends the tenancy (dated today,
 * history kept) and leaves every open job and appointment exactly as it was.
 */
export async function declareOccupancyAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAgent();
  requireCapability(session, "portfolio:write");

  const propertyId = String(form.get("propertyId") ?? "");
  const status = String(form.get("occupancy") ?? "");
  if (!["occupied", "vacant", "unconfirmed"].includes(status)) {
    return { errors: { occupancy: "Choose occupied, vacant or not confirmed." } };
  }

  const result = await declareOccupancy({
    organisationId: session.organisationId,
    propertyId,
    status: status as "occupied" | "vacant" | "unconfirmed",
    actorUserId: session.user.id,
    endCurrentTenancy: form.get("tenantMovedOut") === "yes",
  });

  if (result.status === "not_found") return { message: "Not found." };
  if (result.status === "tenant_on_file") {
    return {
      errors: {
        occupancy:
          "A tenant is on file. To declare the property vacant, tick the box to confirm they have moved out — their tenancy is then ended and kept in the history.",
      },
    };
  }
  if (result.status !== "ok") return { message: "That could not be saved. Please try again." };

  revalidatePath(`/portal/portfolio/${propertyId}`);
  revalidatePath("/portal/portfolio");
  return {
    message: result.endedTenancy
      ? result.openJobsWithTenant > 0
        ? `Saved. The tenancy has ended. ${result.openJobsWithTenant} open job${result.openJobsWithTenant === 1 ? " is" : "s are"} still with that tenant and ${result.openJobsWithTenant === 1 ? "is" : "are"} flagged on the job page; any appointment is unchanged.`
        : "Saved. The tenancy has ended and is kept in the history."
      : "Saved.",
  };
}


/** How this tenant is contacted about scheduling: one explicit channel, with the tenant's text permission confirmed. */
export async function setTenantChannelAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireAgent();
  requireCapability(session, "portfolio:write");

  const propertyId = String(form.get("propertyId") ?? "");
  const tenancyId = String(form.get("tenancyId") ?? "");
  const channel = String(form.get("channel") ?? "");
  if (channel !== "email" && channel !== "sms" && channel !== "office") return { message: "Choose how to contact this tenant." };

  const result = await setTenantChannel(
    session.organisationId,
    propertyId,
    tenancyId,
    channel,
    form.get("smsPermission") === "yes",
    session.user.id,
  );
  if (result.status === "needs_mobile") return { message: "Add a UK mobile number for this tenant first (for example 07700 900123)." };
  if (result.status === "needs_permission") return { message: "Confirm the tenant has agreed to receive text messages." };
  if (result.status === "not_found") return { message: "Not found." };
  if (result.status !== "ok") return { message: "That could not be saved." };

  revalidatePath(`/portal/portfolio/${propertyId}`);
  return { message: "Saved." };
}
