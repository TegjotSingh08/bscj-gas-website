import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { checkAnswers, readAnswers, NO_ENGINEER, type RawAnswers } from "./website-booking-answers";

const NOW = new Date("2026-12-25T09:00:00Z");
const PAST = { start: new Date("2026-10-14T09:00:00Z"), bookedAt: new Date("2026-10-11T12:00:00Z") };
const FUTURE = { start: new Date("2026-12-28T11:00:00Z"), bookedAt: new Date("2026-12-23T12:00:00Z") };
const raw = (over: Partial<RawAnswers> = {}): RawAnswers => ({ houseOrName: "1", street: "Sample Street", town: "", postcode: "WV1 1AA", visit: "", finishedAt: "", engineerId: "", stillToHappen: "", ...over });
const errorsOf = (over: Partial<RawAnswers>, booking = PAST) => {
  const r = checkAnswers(raw(over), booking, NOW);
  return r.ok ? {} : r.errors;
};
const DONE = { visit: "completed", finishedAt: "2026-10-14T10:55", engineerId: NO_ENGINEER };

describe("answers about a website booking", () => {
  test("an unanswered visit is an error whether or not the date has passed", () => {
    for (const booking of [PAST, FUTURE]) assert.ok(errorsOf({}, booking).visit);
  });

  test("a past appointment that has not happened needs the extra confirmation, a future one does not", () => {
    assert.deepEqual(Object.keys(errorsOf({ visit: "not_yet" })), ["stillToHappen"]);
    const past = checkAnswers(raw({ visit: "not_yet", stillToHappen: "yes" }), PAST, NOW);
    assert.ok(past.ok && past.answers.completed === null && past.answers.notes.length === 1);
    const future = checkAnswers(raw({ visit: "not_yet" }), FUTURE, NOW);
    assert.ok(future.ok && future.answers.notes.length === 0);
  });

  test("a finished visit needs both a finish time and an answer about who attended", () => {
    assert.deepEqual(Object.keys(errorsOf({ visit: "completed" })).sort(), ["engineerId", "finishedAt"]);
    const r = checkAnswers(raw(DONE), PAST, NOW);
    assert.ok(r.ok);
    // 10:55 in October is British Summer Time.
    assert.deepEqual(r.answers.completed, { finishedAt: new Date("2026-10-14T09:55:00Z"), engineerId: null });
    assert.deepEqual(r.answers.notes, []);
  });

  test("a finish time that cannot be right is refused", () => {
    for (const finishedAt of ["2026-12-25T09:30", "2026-10-11T09:00", "2026-11-31T10:00", "yesterday"]) assert.ok(errorsOf({ ...DONE, finishedAt }).finishedAt, finishedAt);
  });

  test("another day, or before the appointment, is allowed but pointed out", () => {
    for (const finishedAt of ["2026-10-15T10:00", "2026-10-14T09:30"]) {
      const r = checkAnswers(raw({ ...DONE, finishedAt }), PAST, NOW);
      assert.ok(r.ok && r.answers.notes.length === 1, finishedAt);
    }
  });

  test("a visit still to come cannot be recorded as done", () => {
    assert.ok(errorsOf({ ...DONE }, FUTURE).visit);
  });

  test("the address is checked by the booking form's own rules, and the postcode is tidied", () => {
    assert.deepEqual(Object.keys(errorsOf({ visit: "not_yet", stillToHappen: "yes", houseOrName: "", street: "", postcode: "nowhere" })).sort(), ["houseOrName", "postcode", "street"]);
    const r = checkAnswers(raw({ visit: "not_yet", postcode: "wv11aa", town: "Wolverhampton" }), FUTURE, NOW);
    assert.ok(r.ok);
    assert.deepEqual(r.answers.address, { houseOrName: "1", street: "Sample Street", town: "Wolverhampton", postcode: "WV1 1AA" });
  });

  test("only the known answers are read from a form", () => {
    const form = new FormData();
    form.set("visit", "not_yet");
    form.set("priceTotal", "1");
    form.set("reference", "BSCJ-FORGED");
    assert.deepEqual(readAnswers(form), raw({ houseOrName: "", street: "", postcode: "", visit: "not_yet" }));
  });
});
