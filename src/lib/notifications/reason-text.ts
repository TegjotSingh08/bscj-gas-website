/** Plain-English reasons for why a queued message was stood down, stopped or cannot be sent. */
export function reason(code: string | null): string {
  switch (code) {
    case "tenant_email_missing":
      return "no email address on file for the tenant";
    case "sms_not_enabled":
      return "text messaging is switched off or not fully configured on this deployment; nothing was sent, and it was not sent by email instead";
    case "sms_permission_missing":
      return "this tenant is set to receive texts but no permission is recorded; set it on the property, or choose email";
    case "tenant_mobile_missing":
      return "this tenant is set to receive texts but has no mobile number on file";
    case "tenant_mobile_invalid":
      return "the tenant's number is not a UK mobile, so no text can be sent; correct it on the property";
    case "tenant_office_contact":
      return "this tenant is set to be contacted by the office, so nothing is sent automatically: contact them directly";
    case "sms_outcome_unknown":
      return "we cannot tell whether the text was sent, so it was not tried again in case the tenant got two; check with the tenant, then retry by hand if needed";
    case "sms_undelivered":
      return "the provider reported the text was not delivered; contact the tenant another way";
    case "sms_rejected":
      return "the provider refused the text";
    case "tenant_replaced":
      return "the tenant this job was raised for has moved out, and the job has not been given to the new tenant";
    case "customer_email_missing":
      return "no email address on file for the customer";
    case "tenant_prefers_text":
      return "this tenant chose text messages, and cancellations are not sent by text";
    case "appointment_reinstated":
      return "the same time was booked again, so it is no longer cancelled";
    case "cancelled_time_passed":
      return "the cancelled time had already passed";
    case "told_tenant_replaced":
      return "the tenant who was told that time is no longer on the job, and the new one was never told it";
    case "told_customer_replaced":
      return "the customer who was told that time is no longer on the job";
    case "agency_notice_settled":
      return "it had been answered, sorted out or changed by the time it was due to go";
    case "agency_deactivated":
      return "the agency's account is switched off";
    case "approved_address_changed":
      return "the address changed after somebody approved it";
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
    case "request_already_checked":
      return "somebody had already dealt with the request";
    case "job_cancelled":
      return "the job was cancelled";
    case "job_not_schedulable":
      return "the job no longer needs it: an appointment is already booked, or the work is done";
    case "exception_cleared":
      return "the booking now meets the deadline";
    case "interrupted":
      return "the last attempt did not finish, so we cannot tell whether it was sent; check with them, then retry by hand if needed";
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
