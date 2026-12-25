import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { furtherWorkBilling, furtherWorkVerdict, needsOfficeInvoice, SEPARATE_INVOICE, type FurtherWorkFacts } from "./further-work-model";
import { compareWithQuote, validateLines } from "./model";
import { monthlyFurtherWorkDescription } from "./monthly-model";

const done: FurtherWorkFacts = {
  payer: { kind: "approver" },
  state: "done",
  description: "Replace flexi hose",
  approvedPence: 12050,
  approvedAt: new Date("2026-11-02T10:00:00Z"),
  approvedByName: "Ada Agent",
  completedAt: new Date("2026-11-05T10:00:00Z"),
  completedByName: "Olly Office",
  isAgency: true,
  askedAgain: false,
};

describe("what may be charged", () => {
  test("approved then done, at exactly the approved figure, with who and when", () => {
    const verdict = furtherWorkVerdict(done);
    assert.ok(verdict.billable);
    assert.equal(verdict.pence, 12050);
    assert.match(verdict.description, /Replace flexi hose/);
    assert.match(verdict.evidence, /Approved at £120\.50 on 2 Nov 2026 by Ada Agent\. Marked as done on 5 Nov 2026 by Olly Office\./);
  });

  test("an approval from one party never charges another: held for a person, until that payer's agreement is recorded", () => {
    const held = furtherWorkVerdict({ ...done, payer: { kind: "unconfirmed", payerName: "Lara Landlord" } });
    assert.ok(!held.billable && needsOfficeInvoice(held) && /goes to Lara Landlord, and there is no record that they agreed/.test(held.reason));
    const early = furtherWorkVerdict({ ...done, state: "approved", payer: { kind: "unconfirmed", payerName: "Lara Landlord" } });
    assert.ok(!early.billable && /not marked as done\. The invoice goes to Lara Landlord/.test(early.reason), "said before the work is done");
    const agreed = furtherWorkVerdict({ ...done, payer: { kind: "agreed", payerName: "Lara Landlord", basis: "payer", givenBy: "Lara", givenOn: "2026-11-03" } });
    assert.ok(agreed.billable && agreed.pence === 12050 && /Lara Landlord agreed to pay: Lara, 3 Nov 2026/.test(agreed.evidence));
    const shown = furtherWorkVerdict({ ...done, payer: { kind: "agreed", payerName: "Lara Landlord", basis: "authority", givenBy: "Ada", givenOn: "2026-11-03" } });
    assert.ok(shown.billable && /Agreed for Lara Landlord on authority the agency showed/.test(shown.evidence));
  });

  test("a private customer's approval is described as recorded, not as given by the office", () => {
    const verdict = furtherWorkVerdict({ ...done, isAgency: false, approvedByName: "Olly Office" });
    assert.ok(verdict.billable && /Customer’s approval at £120\.50 recorded on 2 Nov 2026 by Olly Office/.test(verdict.evidence));
  });

  test("done before the date was kept is still billable and says so", () => {
    const verdict = furtherWorkVerdict({ ...done, completedAt: null, completedByName: null });
    assert.ok(verdict.billable && /the date was not kept/.test(verdict.evidence));
  });

  test("every other state is not charged, with a reason", () => {
    for (const state of ["to_price", "to_ask", "awaiting", "approved", "declined", "withdrawn"] as const) {
      const verdict = furtherWorkVerdict({ ...done, state });
      assert.ok(!verdict.billable && verdict.reason.length > 0, state);
      assert.equal(needsOfficeInvoice(verdict), false, state);
    }
    const again = furtherWorkVerdict({ ...done, askedAgain: true });
    assert.ok(!again.billable && /Asked again/.test(again.reason));
  });

  test("done without an approval or an amount is for a person, never for a guess", () => {
    const cases: Partial<FurtherWorkFacts>[] = [{ state: "done_on_visit" }, { approvedAt: null }, { approvedPence: null }, { approvedPence: 0 }, { approvedPence: 1.5 }];
    for (const change of cases) {
      const verdict = furtherWorkVerdict({ ...done, ...change });
      assert.ok(!verdict.billable && verdict.needsPerson, JSON.stringify(change));
    }
  });

  test("where it stands", () => {
    const verdict = furtherWorkVerdict(done);
    assert.equal(furtherWorkBilling({ verdict, claim: null, jobInvoice: { status: "paid" } }), SEPARATE_INVOICE);
    assert.match(furtherWorkBilling({ verdict, claim: null, jobInvoice: { status: "draft" } }), /Left off/);
    assert.match(furtherWorkBilling({ verdict, claim: { status: "sent", number: "BSCJ-001000" }, jobInvoice: null }), /BSCJ-001000/);
  });
});

test("the quote comparison sets approved further work apart from an adjustment", () => {
  assert.deepEqual(compareWithQuote(4500, 16550, 12050), { quotedPence: 4500, invoicedPence: 16550, furtherWorkPence: 12050, differencePence: 0, adjusted: false });
  assert.equal(compareWithQuote(4500, 17550, 12050)!.differencePence, 1000);
});

test("a posted line that names further work is refused", () => {
  const result = validateLines([{ description: "x", quantity: "1", unitPrice: "1", remedialId: "abc" }]);
  assert.ok(!result.ok && /cannot be edited/.test(result.errors.lines!));
});

test("monthly further work reads like its job's own line", () => {
  assert.equal(monthlyFurtherWorkDescription("1 A Road, WV1 1AA\nCP12\nCompleted 01/11/2026 · Job BSCJ-1", "Hose"), "1 A Road, WV1 1AA\nHose\nCompleted 01/11/2026 · Job BSCJ-1");
  assert.equal(monthlyFurtherWorkDescription("Something else", "Hose"), null);
});
