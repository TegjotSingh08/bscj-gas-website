/**
 * What an agency is told about where a job is, in words rather than the
 * lifecycle enum. Each wording says only what the lifecycle itself
 * establishes — in particular it never promises a certificate, which exists
 * only once BSCJ has checked and released one.
 */
export type CustomerStatus = { title: string; detail: string };

export function describeCustomerStatus(
  lifecycle: string,
  invited = true,
  tenantEmailMissing = false,
): CustomerStatus {
  switch (lifecycle) {
    case "tenant_outreach":
    case "awaiting_tenant":
      return {
        title: "Request received — arranging the appointment",
        detail: tenantEmailMissing
          ? "We have no email address for the tenant, so no booking link was sent. BSCJ will contact them directly to agree a time, and the appointment will appear here once it is set."
          : invited
          ? "We will contact the tenant to choose a time that suits them, and the appointment will appear here once it is set."
          : "We will be in touch to arrange access.",
      };
    case "awaiting_scheduling":
      return {
        title: "Access arranged — we will fix the appointment",
        detail:
          "No tenant is being invited. BSCJ will choose a time from the access you gave and confirm it here; until then there is no appointment.",
      };
    case "scheduled":
      return { title: "Appointment scheduled", detail: "A time has been agreed and is shown below." };
    case "engineer_assigned":
      return { title: "Engineer allocated", detail: "An engineer is booked for the appointment shown below." };
    case "in_progress":
      return { title: "Engineer on site", detail: "The visit is under way." };
    case "remedial_required":
      return {
        title: "Further work needed",
        detail: "The visit found something that needs attention. We will be in touch.",
      };
    case "completed":
      /* The record section of the page says whether a certificate has been released. */
      return { title: "Completed", detail: "The visit has been carried out." };
    case "cancelled":
      return { title: "Cancelled", detail: "This job will not go ahead." };
    default:
      return { title: "Request received", detail: "We will be in touch to arrange access." };
  }
}

/** The short form, for a list. */
export function customerStatusLabel(lifecycle: string): string {
  return describeCustomerStatus(lifecycle).title;
}
