import { test } from "node:test";
import assert from "node:assert/strict";

import { reason } from "./reason-text";

test("an invitation stood down because the tenant already booked is not described as a finished job", () => {
  const text = reason("job_not_schedulable");
  assert.match(text, /appointment is already booked/);
  assert.doesNotMatch(text, /^the job is finished$/);
});

test("known reasons keep their wording and unknown ones are shown as they are", () => {
  assert.equal(reason("job_cancelled"), "the job was cancelled");
  assert.equal(reason(null), "retrying");
  assert.equal(reason("something_new"), "something_new");
});
