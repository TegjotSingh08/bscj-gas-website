import { test } from "node:test";
import assert from "node:assert/strict";

import { certificateStage, type StageFacts } from "./certificate-stage";

const stage = (facts: Partial<StageFacts>) => certificateStage({ returnReason: null, waitingDocumentId: null, released: false, draftStarted: false, readyToSign: false, ...facts });

test("a record is where its most pressing fact says", () => {
  assert.equal(stage({}), "to_write");
  assert.equal(stage({ draftStarted: true }), "draft");
  assert.equal(stage({ draftStarted: true, readyToSign: true }), "to_sign");
  assert.equal(stage({ draftStarted: true, readyToSign: true, returnReason: "Check it" }), "sent_back", "it was complete when it was sent back, too");
  assert.equal(stage({ draftStarted: true, waitingDocumentId: "d" }), "with_office");
  assert.equal(stage({ draftStarted: true, released: true }), "issued");
  assert.equal(stage({ released: true, waitingDocumentId: "d" }), "with_office", "a replacement for one already issued");
  assert.equal(stage({ released: true, draftStarted: true, returnReason: "" }), "sent_back", "even if the reason was lost");
});
