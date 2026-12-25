import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { renderAppointmentCancelledEmail } from "@/lib/email/tenant-scheduling";
import { appointmentFromKey, cancellationFromKey, cancellationKey, confirmationKey } from "@/lib/notifications/kinds";
import { decideCancellationNotice, lastTold, type NoticeFacts } from "./cancellation-notice";

const START = new Date("2027-03-02T10:00:00Z");
const facts = (over: Partial<NoticeFacts> = {}): NoticeFacts => ({
  appointmentStart: START,
  now: new Date("2027-02-20T10:00:00Z"),
  audience: "tenant",
  email: "t@example.invalid",
  phone: "07700 900001",
  accessArranged: false,
  movedOut: false,
  channel: "email",
  told: "this_time",
  ...over,
});

describe("when the cancellation email is offered", () => {
  test("only for a current tenant with an email who was told that time", () => {
    assert.equal(decideCancellationNotice(facts()).offer, true);
    const refused: [Partial<NoticeFacts>, RegExp][] = [
      [{ email: "  " }, /no email address/],
      [{ told: "not_told" }, /no record of telling/],
      [{ told: "another_time" }, /a different one/],
      [{ told: "unsure" }, /cannot tell/],
      [{ channel: "sms" }, /chose text messages/],
      [{ channel: "office" }, /contacted by the office/],
      [{ now: START }, /already passed/],
      [{ movedOut: true }, /moved out/],
      [{ audience: null }, /no tenant on this job/],
      [{ accessArranged: true }, /without the tenant/],
      [{ appointmentStart: null }, /no appointment/],
    ];
    for (const [over, reason] of refused) {
      const d = decideCancellationNotice(facts(over));
      assert.equal(d.offer, false, JSON.stringify(over));
      if (!d.offer) assert.match(d.reason, reason);
    }
  });

  test("a refusal gives the number to ring, but never that of somebody who has left", () => {
    assert.equal(decideCancellationNotice(facts({ email: null })).phone, "07700 900001");
    assert.equal(decideCancellationNotice(facts({ movedOut: true })).phone, null);
  });
});

describe("what somebody was last told", () => {
  const other = new Date("2027-03-05T10:00:00Z");
  const at = (h: number) => new Date(Date.UTC(2027, 1, 1, h));
  test("the latest telling wins, whichever order they are read in", () => {
    const tellings = [{ start: other, at: at(2) }, { start: START, at: at(1) }];
    assert.equal(lastTold({ appointmentStart: START, tellings, unsure: false }), "another_time");
    assert.equal(lastTold({ appointmentStart: other, tellings, unsure: false }), "this_time");
    assert.equal(lastTold({ appointmentStart: START, tellings: [], unsure: false }), "not_told");
    assert.equal(lastTold({ appointmentStart: START, tellings: [], unsure: true }), "unsure");
  });
});

describe("the key", () => {
  const intent = {
    jobId: "job-1", audience: "tenant" as const, personId: "tenancy-1", linkFollows: true,
    appointmentStart: START, cancelledAt: new Date("2027-02-20T10:00:00Z"),
  };
  test("carries the whole intent, and is not mistaken for another kind", () => {
    assert.deepEqual(cancellationFromKey(cancellationKey(intent)), intent);
    assert.equal(cancellationFromKey(confirmationKey("job-1", START)), null);
    assert.equal(appointmentFromKey(cancellationKey(intent)), null);
  });
  test("a confirmation retired by a cancellation names no appointment any more", () => {
    assert.equal(appointmentFromKey(`${confirmationKey("job-1", START)}:cancelled:123`), null);
  });
});

describe("the email", () => {
  const base = { reference: "BSCJ-ABC123", address: "7 Bee <Street>", postcode: "WV7 7BB", timeZone: "Europe/London" };
  const july = new Date("2027-07-01T09:00:00Z");
  test("names the cancelled time in London, the address and how to reach us, and no money", () => {
    const email = renderAppointmentCancelledEmail({ ...base, appointmentStart: july, linkFollows: false });
    for (const part of [email.subject, email.text, email.html]) assert.match(part, /1 July 2027 at 10:00/);
    assert.match(email.text, /cancelled/);
    assert.match(email.text, /call or WhatsApp 07494 949648/);
    assert.match(email.text, /WV7 7BB/);
    assert.doesNotMatch(email.text, /£|price|pay|landlord|booking link/i);
    assert.doesNotMatch(email.html, /<Street>/);
  });
  test("with a fresh link it says one is coming, and does not promise it otherwise", () => {
    assert.match(renderAppointmentCancelledEmail({ ...base, appointmentStart: july, linkFollows: true }).text, /booking link separately/);
  });
});
