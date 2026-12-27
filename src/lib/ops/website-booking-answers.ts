/**
 * What a person says about one website booking before it becomes a job. Pure.
 *
 * Only what the calendar cannot know: how its one-line address splits, and
 * whether the visit happened. Service, price, time, customer and reference are
 * not fields here at all, so a form cannot state them.
 *
 * Nothing is defaulted here. An unanswered question is an error, and a date
 * that has passed is never taken as an answer. The form starts the finish time
 * and the engineer with likely values (owner, 27 December 2026), but only after
 * a person says the visit went ahead, and what arrives is checked the same.
 */

import { londonLocalToIso, toLondonLocalInput } from "../access/form";
import { bookingSchema } from "../booking/schema";

export type RawAnswers = {
  houseOrName: string;
  street: string;
  town: string;
  postcode: string;
  /** "" until somebody chooses. */
  visit: string;
  /** `datetime-local`, UK time. */
  finishedAt: string;
  /** "" until chosen, NO_ENGINEER, or an engineer's id. */
  engineerId: string;
  /** Ticked for a past appointment that has not happened. */
  stillToHappen: string;
};

export const ANSWER_FIELDS = ["houseOrName", "street", "town", "postcode", "visit", "finishedAt", "engineerId", "stillToHappen"] as const satisfies readonly (keyof RawAnswers)[];
export const NO_ENGINEER = "not_recorded";

export type Answers = {
  address: { houseOrName: string; street: string; town: string | null; postcode: string };
  /** `engineerId` null means "Not recorded here", said by a person. */
  completed: { finishedAt: Date; engineerId: string | null } | null;
  /** Unusual but possible. Shown at the confirmation step. */
  notes: string[];
};
export type AnswerErrors = Partial<Record<keyof RawAnswers, string>>;

const addressSchema = bookingSchema.pick({ houseOrName: true, street: true, postcode: true });

export function readAnswers(form: FormData): RawAnswers {
  return Object.fromEntries(
    ANSWER_FIELDS.map((key) => {
      const value = form.get(key);
      return [key, typeof value === "string" ? value.trim().slice(0, 300) : ""];
    }),
  ) as RawAnswers;
}

export function checkAnswers(
  raw: RawAnswers,
  booking: { start: Date; bookedAt: Date | null },
  now: Date,
): { ok: true; answers: Answers } | { ok: false; errors: AnswerErrors } {
  const errors: AnswerErrors = {};
  const notes: string[] = [];

  const address = addressSchema.safeParse(raw);
  if (!address.success) {
    for (const issue of address.error.issues) errors[issue.path[0] as keyof RawAnswers] ??= issue.message;
  }
  if (raw.town.length > 60) errors.town = "The town is too long.";

  let completed: Answers["completed"] = null;
  const past = booking.start.getTime() < now.getTime();
  if (raw.visit === "not_yet") {
    if (past && raw.stillToHappen !== "yes") errors.stillToHappen = "The appointment time has passed. Tick to confirm the visit has not happened.";
    if (past) notes.push("The appointment time has passed, and you have said the visit has not happened. The job will show as scheduled for that past time until you move or cancel it.");
  } else if (raw.visit === "completed") {
    if (!past) {
      errors.visit = "This appointment is still to come, so it cannot be recorded as done.";
    } else {
      const iso = londonLocalToIso(raw.finishedAt);
      const finishedAt = iso && iso !== "invalid" ? new Date(iso) : null;
      if (!raw.finishedAt) errors.finishedAt = "Give the date and time the visit finished.";
      // A date that does not exist (31 February) would otherwise roll on to one that does.
      else if (!finishedAt || toLondonLocalInput(finishedAt) !== raw.finishedAt) errors.finishedAt = "That is not a real date and time.";
      else if (finishedAt.getTime() > now.getTime()) errors.finishedAt = "That time has not come yet.";
      else if (booking.bookedAt && finishedAt.getTime() < booking.bookedAt.getTime()) errors.finishedAt = "That is before the customer booked.";
      else {
        completed = { finishedAt, engineerId: raw.engineerId === NO_ENGINEER ? null : raw.engineerId };
        if (raw.finishedAt.slice(0, 10) !== toLondonLocalInput(booking.start)!.slice(0, 10)) notes.push("The finish date is not the day of the appointment. Check it is right.");
        else if (finishedAt.getTime() < booking.start.getTime()) notes.push("The finish time is before the appointment was due to start. Check it is right.");
      }
      if (!raw.engineerId) errors.engineerId = "Choose who attended, or “Not recorded here”.";
    }
  } else {
    errors.visit = "Say whether the visit has happened.";
  }

  if (Object.keys(errors).length > 0 || !address.success) return { ok: false, errors };
  return {
    ok: true,
    answers: {
      address: {
        houseOrName: address.data.houseOrName,
        street: address.data.street,
        town: raw.town || null,
        // One space before the last three characters, as the calendar entry and every other record have it.
        postcode: address.data.postcode.replace(/\s*(\d[A-Z]{2})$/, " $1"),
      },
      completed,
      notes,
    },
  };
}
