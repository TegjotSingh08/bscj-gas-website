/** Why website bookings cannot be shown. Never worded as if there were none. */
export const UNAVAILABLE = {
  calendar_not_connected: "This office is not connected to the booking calendar, so website bookings cannot be listed. That does not mean there are none.",
  calendar_unavailable: "The booking calendar could not be read just now. That does not mean there are no bookings. Reload the page to try again.",
  database_unavailable: "The recorded jobs could not be read, so nothing here can be called recorded or not. Reload the page to try again.",
} as const;
