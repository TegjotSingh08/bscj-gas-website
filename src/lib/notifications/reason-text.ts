/** Plain-English reasons for why a queued message was stood down, stopped or cannot be sent. */
export function reason(code: string | null): string {
  switch (code) {
    case "tenant_email_missing":
      return "no email address on file for the tenant";
    case "tenant_replaced":
      return "the tenant this job was raised for has moved out, and the job has not been given to the new tenant";
    case "agent_email_missing":
      return "no email address on file for the agency";
    case "bscj_email_missing":
      return "BOOKING_NOTIFICATION_EMAIL is not configured";
    case "transport_not_configured":
      return "the email provider is not configured";
    case "superseded_by_appointment_change":
      return "the appointment changed";
    case "budget_exhausted":
      return "the test deployment's email limit is used up, so nothing was sent; retry it by hand if the limit is raised";
    case "budget_unavailable":
      return "the test deployment's email limit could not be checked, so nothing was sent";
    case "recipient_not_allowed":
      return "this deployment is not allowed to send to that address";
    case "job_cancelled":
      return "the job was cancelled";
    case "job_not_schedulable":
      return "the job no longer needs it: an appointment is already booked, or the work is done";
    case "exception_cleared":
      return "the booking now meets the deadline";
    case "timeout":
      return "the provider did not answer in time";
    case "rate_limited":
      return "the provider is rate limiting us";
    case "unauthorised":
      return "the provider rejected our credentials";
    case null:
      return "retrying";
    default:
      return code;
  }
}
