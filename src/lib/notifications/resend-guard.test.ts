import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { decideInvitationResend } from "./resend-guard";

const base = { reference: "BSCJ-ABC123", tenancyId: "t1", tenantEmail: "t@example.invalid", pendingInvitations: 0 };

describe("queuing another tenant invitation", () => {
  test("is allowed when there is an address and nothing waiting", () => {
    assert.deepEqual(decideInvitationResend(base), { ok: true });
  });

  test("is refused with no tenant", () => {
    const d = decideInvitationResend({ ...base, tenancyId: null });
    assert.ok(!d.ok && d.reason === "no_tenant");
  });

  test("is refused with no address, and names the reference and the self-service route", () => {
    for (const tenantEmail of [null, "", "   "]) {
      const d = decideInvitationResend({ ...base, tenantEmail });
      assert.ok(!d.ok && d.reason === "no_email");
      assert.match(d.message, /BSCJ-ABC123/);
      assert.match(d.message, /\/schedule/);
      assert.match(d.message, /Change tenant/);
    }
  });

  test("is refused while one is already pending, so recovery cannot send two", () => {
    const d = decideInvitationResend({ ...base, pendingInvitations: 1 });
    assert.ok(!d.ok && d.reason === "already_queued");
  });

  test("a missing address is reported before a queued one", () => {
    const d = decideInvitationResend({ ...base, tenantEmail: null, pendingInvitations: 1 });
    assert.ok(!d.ok && d.reason === "no_email");
  });
});

describe("a job whose tenant has moved out", () => {
  test("is refused before anything else, and says who to ask", () => {
    const d = decideInvitationResend({ ...base, tenancyEnded: true, pendingInvitations: 1 });
    assert.ok(!d.ok && d.reason === "tenant_replaced");
    assert.match(d.message, /moved out/);
    assert.match(d.message, /current tenant/);
  });
});
