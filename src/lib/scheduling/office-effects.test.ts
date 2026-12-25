import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { can } from "@/lib/auth/roles";
import type { JobLifecycleStatus } from "@/lib/jobs/lifecycle";
import { canReinvite, officeOption, officeOptions, type OfficeJobFacts } from "./office-effects";

const facts = (over: Partial<OfficeJobFacts> = {}): OfficeJobFacts => ({
  lifecycleStatus: "tenant_outreach",
  hasAppointment: false,
  engineerAssigned: false,
  hasTenant: true,
  tenantHasEmail: true,
  tenantReplaced: false,
  liveInvoice: false,
  invitationPending: false,
  ...over,
});
const scheduled = (over: Partial<OfficeJobFacts> = {}) =>
  facts({ lifecycleStatus: "scheduled", hasAppointment: true, ...over });

describe("the capability", () => {
  test("only an administrator may schedule or cancel for BSCJ", () => {
    assert.equal(can("admin", "job:schedule"), true);
    for (const role of ["engineer", "agent_owner", "agent_member"] as const) {
      assert.equal(can(role, "job:schedule"), false, role);
    }
  });
});

describe("an appointment in the website's calendar", () => {
  test("offers none of the four acts, nor a fresh link, and says what to do instead", () => {
    for (const appointmentSource of ["external", "external_unknown"] as const) {
      for (const f of [scheduled({ appointmentSource }), facts({ appointmentSource })]) {
        for (const option of Object.values(officeOptions(f))) assert.ok(!option.allowed && /change the entry in the website calendar/.test(option.reason));
        assert.equal(canReinvite(f).ok, false);
      }
    }
    assert.deepEqual(officeOptions(scheduled({ appointmentSource: "own" })), officeOptions(scheduled()));
  });
});

describe("a job whose access was arranged without a tenant", () => {
  const arranged = (over: Partial<OfficeJobFacts> = {}) =>
    facts({ lifecycleStatus: "awaiting_scheduling", hasTenant: false, tenantHasEmail: false, accessArranged: true, ...over });

  test("can be booked by the office, like any unscheduled job", () => {
    const o = officeOptions(arranged());
    assert.equal(o.book.allowed, true);
    assert.equal(o.move.allowed, false);
    assert.equal(o.cancel_job.allowed, true);
  });

  test("says nobody is emailed, and never mentions a tenant link", () => {
    const o = officeOption("book", arranged());
    assert.ok(o.allowed);
    if (o.allowed) {
      const text = o.effects.join(" ");
      assert.match(text, /without a tenant, so nobody is emailed/);
      assert.doesNotMatch(text, /tenant on file|fresh link|queued for the tenant/);
    }
  });

  test("cancelling its appointment returns it to 'Access arranged', not 'Awaiting tenant'", () => {
    const o = officeOption("cancel_appointment", arranged({ lifecycleStatus: "scheduled", hasAppointment: true }));
    assert.ok(o.allowed);
    if (o.allowed) assert.match(o.effects.join(" "), /Access arranged/);
  });
});

describe("what is offered", () => {
  test("an unscheduled job can be booked, not moved or have an appointment cancelled", () => {
    const o = officeOptions(facts());
    assert.equal(o.book.allowed, true);
    assert.equal(o.move.allowed, false);
    assert.equal(o.cancel_appointment.allowed, false);
    assert.equal(o.cancel_job.allowed, true);
  });

  test("a scheduled job can be moved or cancelled, not booked again", () => {
    const o = officeOptions(scheduled());
    assert.equal(o.book.allowed, false);
    assert.equal(o.move.allowed, true);
    assert.equal(o.cancel_appointment.allowed, true);
  });

  test("work under way or finished is refused for every act", () => {
    for (const status of ["in_progress", "remedial_required", "completed", "cancelled"] as JobLifecycleStatus[]) {
      for (const [name, option] of Object.entries(
        officeOptions(facts({ lifecycleStatus: status, hasAppointment: true })),
      )) {
        assert.equal(option.allowed, false, `${status}/${name}`);
      }
    }
  });

  test("a replaced tenant blocks booking and moving but not ending the job", () => {
    const o = officeOptions(scheduled({ tenantReplaced: true }));
    assert.equal(o.move.allowed, false);
    assert.equal(o.cancel_appointment.allowed, false);
    assert.equal(o.cancel_job.allowed, true);
  });

  test("a live invoice blocks cancelling the job, and says to void it", () => {
    const o = officeOption("cancel_job", scheduled({ liveInvoice: true }));
    assert.equal(o.allowed, false);
    assert.match((o as { reason: string }).reason, /Void it first/);
  });

  test("moving an allocated job says the engineer comes off; an unallocated one does not", () => {
    const withEngineer = officeOption("move", scheduled({ lifecycleStatus: "engineer_assigned", engineerAssigned: true }));
    assert.ok(withEngineer.allowed && withEngineer.effects.some((e) => /engineer is taken off/i.test(e)));
    const without = officeOption("move", scheduled());
    assert.ok(without.allowed && without.effects.some((e) => /No engineer is allocated/.test(e)));
  });

  test("no tenant email is stated plainly in the effects, and a fresh link is not offered", () => {
    const o = officeOption("book", facts({ tenantHasEmail: false }));
    assert.ok(o.allowed && o.effects.some((e) => /no email address/i.test(e)));
    assert.equal(canReinvite(facts({ tenantHasEmail: false })).ok, false);
    assert.equal(canReinvite(facts({ invitationPending: true })).ok, false);
    assert.equal(canReinvite(facts()).ok, true);
  });
});
