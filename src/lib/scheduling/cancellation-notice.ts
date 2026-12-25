/**
 * Whether the office may email somebody that their appointment is cancelled.
 *
 * Pure, and the one rule behind both the tick box and the server's own check,
 * so the screen cannot offer an email the service would not queue.
 *
 * The email is only for a person who was **told that time**: a cancellation of
 * a visit nobody knew about is alarming and useless. "Told" means a message
 * the provider accepted, or the person choosing the time themselves. Anything
 * less certain is a phone call, and the reason says so.
 */

export type NoticeAudience = "tenant" | "customer";

/** What our records say the person was last told. */
export type Told =
  /** This time, and nothing later. */
  | "this_time"
  /** A different time. They may be expecting the visit then. */
  | "another_time"
  /** An attempt was made and nobody can say whether it arrived. */
  | "unsure"
  | "not_told";

export type NoticeFacts = {
  appointmentStart: Date | null;
  now: Date;
  /** Null when nobody on the job was ever expecting the visit. */
  audience: NoticeAudience | null;
  email: string | null;
  phone: string | null;
  /** Access was arranged without the tenant (vacant, keys, key safe). */
  accessArranged: boolean;
  /** The tenant on the job has moved out. */
  movedOut: boolean;
  /** `email`, `sms` or `office`: the tenant's recorded choice. */
  channel: string;
  told: Told;
};

export type NoticeDecision =
  | { offer: true; audience: NoticeAudience; phone: string | null }
  | { offer: false; audience: NoticeAudience | null; phone: string | null; reason: string };

export function decideCancellationNotice(facts: NoticeFacts): NoticeDecision {
  const phone = (facts.phone ?? "").trim() || null;
  const no = (reason: string, over: { phone?: string | null } = {}): NoticeDecision => ({
    offer: false,
    audience: facts.audience,
    phone: "phone" in over ? (over.phone ?? null) : phone,
    reason,
  });

  if (!facts.appointmentStart) return no("There is no appointment to cancel.");
  if (facts.accessArranged) {
    return no("Access is arranged without the tenant, so nobody is emailed. Tell whoever is giving access.", { phone: null });
  }
  if (!facts.audience) {
    return no("There is no tenant on this job, so nobody can be emailed. Tell whoever is giving access.", { phone: null });
  }
  const who = facts.audience;
  /* Their number is not the one to ring: they no longer live there. */
  if (facts.movedOut) {
    return no("The tenant on this job has moved out, so they are not emailed. Check with the agency who is expecting the visit.", { phone: null });
  }
  if (facts.appointmentStart.getTime() <= facts.now.getTime()) {
    return no(`The time has already passed, so an email would be too late. Contact the ${who} directly.`);
  }
  if (facts.channel === "office") {
    return no("This tenant is set to be contacted by the office, so nothing is emailed.");
  }
  if (facts.channel === "sms") {
    return no("This tenant chose text messages, and cancellations are not sent by text.");
  }
  if (!(facts.email ?? "").trim()) {
    return no(`There is no email address on file for the ${who}.`);
  }
  if (facts.told === "another_time") {
    return no(`The last time we told the ${who} was a different one, so they may be expecting a visit then. An email about this time would confuse them.`);
  }
  if (facts.told === "unsure") {
    return no(`We cannot tell whether the ${who} was told this time, so no email is offered.`);
  }
  if (facts.told === "not_told") {
    return no(`We have no record of telling the ${who} this time, so no email is offered. If you told them yourself, tell them it is cancelled.`);
  }
  return { offer: true, audience: who, phone };
}

/** One thing the person was told, or chose. */
export type Telling = { start: Date; at: Date };

/**
 * What they were last told, from everything on record.
 *
 * The **latest** telling wins: somebody told Tuesday, then Wednesday, is
 * expecting Wednesday even if the job has since gone back to Tuesday.
 */
export function lastTold(input: {
  appointmentStart: Date;
  tellings: readonly Telling[];
  /** An attempt about this time ended without a clear answer. */
  unsure: boolean;
}): Told {
  if (input.unsure) return "unsure";
  const latest = [...input.tellings].sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  if (!latest) return "not_told";
  return latest.start.getTime() === input.appointmentStart.getTime() ? "this_time" : "another_time";
}
