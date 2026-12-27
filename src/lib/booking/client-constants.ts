/**
 * Booking facts a browser may have that say nothing about price.
 *
 * On their own because importing them from `config` or `holds` brings the whole
 * price list along, and a tenant's page must not carry it even unseen.
 */
export const BOOKING_TIME_ZONE = "Europe/London";

/** When the countdown turns into a warning. */
export const HOLD_WARNING_SECONDS = 300;
