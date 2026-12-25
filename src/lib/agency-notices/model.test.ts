import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { agencyNeeds, nextNotice, noticeFromKey, noticeKey, renderAgencyNotice, type NoticeFacts } from "./model";

const facts: NoticeFacts = { jobId: "job", jobCancelledAt: null, hasAppointment: false, awaiting: [], step: null, lastCancelled: null };
const NOW = new Date("2026-12-28T10:00:00Z");
const reasons = (over: Partial<NoticeFacts>) => agencyNeeds({ ...facts, ...over }).map((need) => need.reason);

describe("what an agency may be told", () => {
  test("nothing unless something is waiting on it", () => {
    assert.deepEqual(reasons({}), []);
    for (const step of ["phone_tenant", "waiting_on_tenant", "invitation_failed", "book_visit", "confirm_collection"] as const) assert.deepEqual(reasons({ step }), []);
    for (const step of ["ask_agency_tenant_left", "ask_agency_no_access", "ask_agency_details"] as const) assert.deepEqual(reasons({ step }), ["access"]);
  });

  test("a cancelled visit is news until another is booked, and a cancelled job outranks everything", () => {
    const lastCancelled = { at: NOW, start: NOW };
    assert.deepEqual(reasons({ lastCancelled }), ["cancelled"]);
    assert.deepEqual(reasons({ lastCancelled, hasAppointment: true }), []);
    assert.deepEqual(reasons({ jobCancelledAt: NOW, awaiting: [{ id: "a", pence: 1 }], step: "ask_agency_details" }), ["cancelled"]);
  });

  test("a new figure or a new item is a new question; the order they come back in is not", () => {
    const subject = (awaiting: NoticeFacts["awaiting"]) => agencyNeeds({ ...facts, awaiting })[0]!.subject;
    const [a, b] = [{ id: "a", pence: 100 }, { id: "b", pence: 200 }];
    assert.equal(subject([a, b]), subject([b, a]));
    assert.notEqual(subject([a]), subject([{ ...a, pence: 101 }]));
    assert.notEqual(subject([a]), subject([a, b]));
  });

  test("the key reads back, and anything else does not", () => {
    assert.deepEqual(noticeFromKey(noticeKey("access", "job", "code", 2)), { reason: "access", jobId: "job", subject: "code", n: 2 });
    for (const bad of ["", "agency-access-needed:job:code", "invoice-issue:job:code:1", "agency-access-needed:job:code:x", "agency-access-needed:job:code:1:2"]) assert.equal(noticeFromKey(bad), null);
  });

  test("once at a time, a reminder after a day, and a failed one is dealt with where failures are", () => {
    const at = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);
    assert.deepEqual(nextNotice([], NOW), { ok: true, n: 1, reminder: false });
    assert.equal(nextNotice([{ n: 1, state: "pending", sentAt: null, lastError: null }], NOW).ok, false);
    assert.equal(nextNotice([{ n: 1, state: "failed", sentAt: null, lastError: "interrupted" }], NOW).ok, false);
    assert.equal(nextNotice([{ n: 1, state: "sent", sentAt: at(23), lastError: null }], NOW).ok, false);
    assert.deepEqual(nextNotice([{ n: 1, state: "sent", sentAt: at(24), lastError: null }], NOW), { ok: true, n: 2, reminder: true });
    assert.deepEqual(nextNotice([{ n: 1, state: "cancelled", sentAt: null, lastError: "agency_notice_settled" }], NOW), { ok: true, n: 2, reminder: false });
  });

  test("the email gives no amount and says a sign-in is needed", () => {
    const need = agencyNeeds({ ...facts, awaiting: [{ id: "a", pence: 12050 }] })[0]!;
    const email = renderAgencyNotice({ need, reference: "BSCJ-TEST01", address: "14 <Fixture> Street", postcode: "WV1 1AA", link: "https://pilot.example/portal/jobs/1" });
    for (const text of [email.html, email.text, email.subject]) assert.ok(!text.includes("120") && !text.includes("£"));
    assert.ok(email.html.includes("14 &lt;Fixture&gt; Street"));
    assert.match(email.text, /asked to sign in/);
  });
});
