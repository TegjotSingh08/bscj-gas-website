import { test, describe, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

/**
 * "Resume collection" must be refused by the server when the confirmation is
 * missing, whatever the browser form did. The checkbox carries no `required`
 * attribute, so the page does not stop a submit: this does.
 */

const calls: string[] = [];

mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module("@/lib/audit/record", {
  namedExports: { recordAudit: async () => void calls.push("audit") },
});
mock.module("@/lib/auth/roles", { namedExports: { assertCan: () => {} } });
mock.module("@/lib/auth/session", {
  namedExports: {
    requireAdmin: async () => ({ user: { id: "admin-1", email: "admin@example.invalid", role: "admin" } }),
  },
});
mock.module("@/lib/billing/automation", {
  namedExports: { autoInvoiceJob: async () => {}, invoiceOlderJobs: async () => {}, OLDER_JOBS_PER_PRESS: 1 },
});
mock.module("@/lib/billing/attention", {
  namedExports: {
    ATTENTION_CODES: { refund: "refund", dispute: "dispute" },
    invoiceAttentionKey: (id: string, code: string) => `${id}:${code}`,
    resolveAttention: async () => void calls.push("resolve"),
    resolveAttentionById: async () => {},
  },
});
mock.module("@/lib/billing/holds", {
  namedExports: {
    placeHold: async () => {},
    releaseHold: async () => {
      calls.push("release");
      return true;
    },
  },
});
mock.module("@/lib/billing/settings", {
  namedExports: { BILLING_AUTOMATION_KEY: "k", updateCategory: () => ({}) },
});
mock.module("@/lib/settings/business-identity", { namedExports: { parseInvoiceTerms: () => null } });
mock.module("@/lib/settings/store", {
  namedExports: { getBillingAutomation: async () => ({}), putSetting: async () => {} },
});

const { resumeCollectionAction } = await import("./actions");

function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}

describe("resumeCollectionAction", () => {
  beforeEach(() => {
    calls.length = 0;
  });

  test("without the confirmation nothing is released, resolved or audited", async () => {
    const out = await resumeCollectionAction({}, form({ invoiceId: "inv-1" }));
    assert.match(out.error ?? "", /Tick the box/);
    assert.deepEqual(calls, []);
  });

  test("any value other than yes is not a confirmation", async () => {
    const out = await resumeCollectionAction({}, form({ invoiceId: "inv-1", confirm: "on" }));
    assert.ok(out.error);
    assert.deepEqual(calls, []);
  });

  test("with the confirmation the holds are released and the action is audited", async () => {
    const out = await resumeCollectionAction({}, form({ invoiceId: "inv-1", confirm: "yes" }));
    assert.ok(out.message);
    assert.ok(calls.includes("release") && calls.includes("audit"));
  });
});
