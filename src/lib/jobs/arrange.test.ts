import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { arrangeStep, type ArrangeFacts } from "./arrange";

const facts = (over: Partial<ArrangeFacts> = {}): ArrangeFacts => ({ lifecycleStatus: "awaiting_tenant", hasAppointment: false, accessMethod: null, collectionState: null, keysCollected: false, keysReturned: false, hasTenancy: true, tenancyEnded: false, tenantEmail: true, tenantPhone: true, invitation: "sent", lastContact: null, ...over });
const code = (over: Partial<ArrangeFacts>) => arrangeStep(facts(over))?.code ?? null;

describe("whose move it is", () => {
  test("an invited tenant is the only case that is not the office's move", () => {
    assert.equal(arrangeStep(facts())!.owner, "tenant");
    for (const over of [{ invitation: "failed" }, { tenantEmail: false }, { hasTenancy: false }, { tenancyEnded: true }, { lifecycleStatus: "awaiting_scheduling" }] as Partial<ArrangeFacts>[]) {
      assert.equal(arrangeStep(facts(over))!.owner, "office", JSON.stringify(over));
    }
  });

  test("no email means a phone call, not a wait for a link that was never sent", () => {
    assert.equal(code({ tenantEmail: false, invitation: "pending" }), "phone_tenant");
  });

  test("no way to reach the tenant, or wrong details, goes back to the agency", () => {
    assert.equal(code({ tenantEmail: false, tenantPhone: false }), "ask_agency_details");
    assert.equal(code({ lastContact: "wrong_details" }), "ask_agency_details");
  });

  test("a tenant who has moved out is never offered as somebody to ring", () => {
    assert.equal(code({ tenancyEnded: true, invitation: "failed" }), "ask_agency_tenant_left");
  });

  test("a delivery failure is not hidden by an earlier unanswered call", () => {
    assert.equal(code({ invitation: "failed", lastContact: "no_answer" }), "invitation_failed");
  });
});

test("somebody getting through after the email failed makes it the tenant's move, for three days", () => {
  const failed = { invitation: "failed", lastContact: "sent_message" } as const;
  assert.equal(code({ ...failed, contactSinceInvitation: true, quietDays: 0 }), "waiting_on_tenant");
  assert.equal(code({ ...failed, contactSinceInvitation: true, quietDays: 3 }), "invitation_failed");
  assert.equal(code({ ...failed, contactSinceInvitation: false, quietDays: 0 }), "invitation_failed", "a call made before the link was sent does not answer for it");
});

describe("keys", () => {
  const keys = { accessMethod: "collect_keys", lifecycleStatus: "awaiting_scheduling" } as const;
  test("a requested collection is confirmed before the visit is booked", () => {
    assert.equal(code({ ...keys, collectionState: "requested" }), "confirm_collection");
    assert.equal(code({ ...keys, collectionState: "confirmed" }), "book_visit");
  });
  test("a booked visit with an unconfirmed collection still needs somebody", () => {
    assert.equal(code({ ...keys, lifecycleStatus: "scheduled", hasAppointment: true, collectionState: "requested" }), "confirm_collection");
  });
  test("keys still out after the job closes are not forgotten", () => {
    assert.equal(code({ ...keys, lifecycleStatus: "completed", hasAppointment: true, collectionState: "confirmed", keysCollected: true }), "return_keys");
    assert.equal(code({ ...keys, lifecycleStatus: "completed", hasAppointment: true, collectionState: "confirmed", keysCollected: true, keysReturned: true }), null);
  });
});

test("a booked or finished job has nothing to arrange", () => {
  assert.equal(code({ lifecycleStatus: "scheduled", hasAppointment: true }), null);
  assert.equal(code({ lifecycleStatus: "cancelled" }), null);
});
