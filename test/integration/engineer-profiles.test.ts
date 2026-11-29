import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  connect,
  reset,
  start,
  stop,
  type Connection,
} from "../support/disposable-postgres";
import { setDbForTesting } from "../../src/lib/db/client";
import { seed, type Fixture, BOILER_ROW_1 } from "../support/fixtures";
import { TEST_SIGNATURE_PNG } from "../support/signature";
import {
  getEngineerWithProfile,
  getProfileFor,
  listEngineers,
  saveEngineerProfile,
} from "../../src/lib/engineers/profile-store";
import {
  loadCertificateDraft,
  saveCertificateDraft,
  signCertificateDraft,
  submitCertificateDraft,
} from "../../src/lib/documents/certificate-drafts";
import {
  buildCp12Payload,
  type Cp12PrefillFacts,
} from "../../src/lib/jobs/cp12-prefill";

/**
 * Admin-managed engineer certificate profiles, against a real database.
 *
 * **What this is for.** The *Company / Installer* block on a gas safety record
 * used to come from the global business identity and `app_user.name`. That is
 * correct for exactly one engineer working under exactly one trading name and
 * quietly wrong for anybody else — a second engineer would have printed the
 * first one's company and registration number on every certificate they
 * issued.
 *
 * Everything below goes through the production functions. Nothing constructs
 * a session the application would not accept, and no check is bypassed.
 *
 * Every profile here is fictional. The real engineer's details are not in
 * this repository, in any fixture or in any test.
 */

let conn: Connection;
let fixture: Fixture;

const SPECIMEN = new Uint8Array(
  readFileSync("docs/acceptance/TEST-NOT-VALID-certificate.pdf"),
);

before(async () => {
  await start();
  conn = await connect();
  setDbForTesting(conn.db as never);
  process.env.BSCJ_DOCUMENT_STORE = "local";
  process.env.BSCJ_DOCUMENT_DIR = process.env.BSCJ_DOCUMENT_DIR ?? "/tmp";
});

after(async () => {
  setDbForTesting(null);
  await stop();
});

beforeEach(async () => {
  await reset(conn);
  fixture = await seed(conn);
  await conn.client.query(
    "update job set assigned_engineer_id = $1 where id = $2",
    [fixture.engineerUserId, fixture.jobId],
  );
});

/** The sessions the guards actually receive, built the way the app builds them. */
const admin = (): never =>
  ({
    user: {
      id: fixture.adminUserId,
      email: "admin@fixture.example.invalid",
      role: "admin",
    },
    scope: { kind: "all" },
  }) as never;

const engineer = (): never =>
  ({
    user: {
      id: fixture.engineerUserId,
      email: "engineer@fixture.example.invalid",
      role: "engineer",
    },
    scope: { kind: "assigned", userId: fixture.engineerUserId },
  }) as never;

const otherEngineer = (): never =>
  ({
    user: {
      id: fixture.otherEngineerUserId,
      email: "engineer2@fixture.example.invalid",
      role: "engineer",
    },
    scope: { kind: "assigned", userId: fixture.otherEngineerUserId },
  }) as never;

const agent = (): never =>
  ({
    user: {
      id: fixture.agentUserId,
      email: "agent@fixture.example.invalid",
      role: "agent_owner",
      agentOrganisationId: fixture.organisationId,
    },
    scope: { kind: "organisation", organisationId: fixture.organisationId },
  }) as never;

/** Two fictional businesses, so one engineer's details can never pass for the other's. */
const FIRST = {
  printName: "A. Fixture-Engineer",
  companyName: "Fixture Gas Ltd",
  addressLines: ["Unit 11b, Fixture Estate", "Fixture Street"],
  postcode: "WV1 1AA",
  phone: "07000000001",
  gasSafeNumber: "111111",
  idCardNumber: "222222",
};

const SECOND = {
  printName: "B. Other-Engineer",
  companyName: "Other Gas Ltd",
  addressLines: ["3 Other Road"],
  postcode: "WV9 9ZZ",
  phone: "07000000002",
  gasSafeNumber: "999999",
  idCardNumber: "888888",
};

/**
 * The prefill for a job, built the way the session route builds it.
 *
 * The engineer profile comes from the **job's assigned engineer**, read from
 * the job row — which is the behaviour under test, so it is resolved here
 * rather than passed in.
 */
async function prefillFor(jobId: string) {
  const { rows } = await conn.client.query<{
    assigned: string | null;
    name: string | null;
    reference: string;
  }>(
    `select j.assigned_engineer_id as assigned, u.name, j.reference
       from job j left join app_user u on u.id = j.assigned_engineer_id
      where j.id = $1`,
    [jobId],
  );
  const job = rows[0];

  const facts: Cp12PrefillFacts = {
    reference: job.reference,
    property: {
      houseOrName: "14",
      street: "Fixture Street",
      town: "Wolverhampton",
      postcode: "WV1 1AA",
    },
    tenancy: null,
    customer: { name: "Ada Fixture", company: null, phone: "+447700900001" },
    engineerName: job.name,
    engineerProfile: await getProfileFor(job.assigned),
    business: {
      displayName: "BSCJ (FIXTURE)",
      addressLines: ["1 Fixture Street", "Wolverhampton"],
      postcode: "WV1 1AA",
      phone: "01900000000",
      gasSafeNumber: "555555",
    },
  };

  return buildCp12Payload(facts, new Date("2026-10-02T09:00:00Z"));
}

async function countRows(table: string, where = ""): Promise<number> {
  const { rows } = await conn.client.query<{ n: string }>(
    `select count(*)::text as n from ${table} ${where}`,
  );
  return Number(rows[0].n);
}

describe("only an administrator may hold an engineer's certificate details", () => {
  test("an administrator can write one", async () => {
    const result = await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });
    assert.equal(result.ok, true);
    assert.equal(await countRows("engineer_certificate_profile"), 1);
  });

  test("an engineer cannot write their own", async () => {
    /*
      Not because they would lie. A Gas Safe registration printed on a
      compliance document is the office's record of who carried out the work,
      and an engineer who could edit it could edit it mid-visit.
    */
    await assert.rejects(
      () =>
        saveEngineerProfile({
          session: engineer(),
          userId: fixture.engineerUserId,
          profile: FIRST,
        }),
      "the capability check refuses before anything is written",
    );
    assert.equal(await countRows("engineer_certificate_profile"), 0);
  });

  test("an engineer cannot write somebody else's", async () => {
    await assert.rejects(() =>
      saveEngineerProfile({
        session: engineer(),
        userId: fixture.otherEngineerUserId,
        profile: FIRST,
      }),
    );
    assert.equal(await countRows("engineer_certificate_profile"), 0);
  });

  test("an agency user cannot write one or read the list", async () => {
    /*
      **Refused by scope, not by capability, and the difference is worth
      asserting.** `agent_owner` genuinely holds `user:manage` — it is how an
      agency adds a colleague to its own account — so the capability check
      passes and the thing that stops them is that their scope is one
      organisation rather than the whole business. That is the check doing the
      work here, and a test that only proved "an agent is refused" would not
      have noticed if it were the other one.
    */
    const written = await saveEngineerProfile({
      session: agent(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });
    assert.equal(written.ok, false);
    assert.ok(!written.ok);
    assert.match(
      written.error,
      /could not be found/i,
      "and it reads the same as an engineer who does not exist",
    );

    assert.equal(
      await listEngineers(agent()),
      null,
      "BSCJ's engineers are not an agency's to list",
    );
    assert.equal(
      await getEngineerWithProfile(agent(), fixture.engineerUserId),
      null,
    );
    assert.equal(await countRows("engineer_certificate_profile"), 0);
  });

  test("an engineer cannot read the engineer list or the editor", async () => {
    await assert.rejects(() => listEngineers(engineer()));
    await assert.rejects(() =>
      getEngineerWithProfile(engineer(), fixture.engineerUserId),
    );
  });

  test("a profile cannot be written against an administrator or an agency user", async () => {
    /*
      It would be detail that can never reach a certificate, stored against an
      account that never carries out an inspection.
    */
    for (const userId of [fixture.adminUserId, fixture.agentUserId]) {
      const result = await saveEngineerProfile({
        session: admin(),
        userId,
        profile: FIRST,
      });
      assert.equal(result.ok, false);
      assert.ok(!result.ok);
      assert.match(result.error, /could not be found/i);
    }
    assert.equal(await countRows("engineer_certificate_profile"), 0);
  });

  test("a job id is not an engineer id", async () => {
    const result = await saveEngineerProfile({
      session: admin(),
      userId: fixture.jobId,
      profile: FIRST,
    });
    assert.equal(result.ok, false);
  });

  test("the list holds engineers only", async () => {
    const list = await listEngineers(admin());
    assert.ok(list);
    assert.equal(list.length, 2, "the two fixture engineers, and nobody else");
    const ids = list.map((e) => e.id).sort();
    assert.deepEqual(
      ids,
      [fixture.engineerUserId, fixture.otherEngineerUserId].sort(),
    );
    assert.equal(ids.includes(fixture.adminUserId), false);
    assert.equal(ids.includes(fixture.agentUserId), false);
  });

  test("the list says who has a profile and under which company", async () => {
    let list = await listEngineers(admin());
    assert.ok(list);
    assert.deepEqual(
      list.map((e) => e.hasProfile),
      [false, false],
    );

    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });

    list = await listEngineers(admin());
    assert.ok(list);
    const mine = list.find((e) => e.id === fixture.engineerUserId);
    assert.ok(mine);
    assert.equal(mine.hasProfile, true);
    assert.equal(mine.companyName, "Fixture Gas Ltd");
  });
});

describe("saving and reopening", () => {
  test("what was typed is what comes back", async () => {
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });

    const reopened = await getEngineerWithProfile(
      admin(),
      fixture.engineerUserId,
    );
    assert.ok(reopened);
    assert.deepEqual(reopened.profile, FIRST);
    assert.ok(reopened.updatedAt, "it records when");
    assert.equal(reopened.updatedByName, "Fixture Admin");
  });

  test("saving twice updates the one row rather than adding another", async () => {
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: { ...FIRST, companyName: "Fixture Gas Ltd (renamed)" },
    });

    assert.equal(await countRows("engineer_certificate_profile"), 1);
    const reopened = await getEngineerWithProfile(
      admin(),
      fixture.engineerUserId,
    );
    assert.equal(reopened?.profile.companyName, "Fixture Gas Ltd (renamed)");
  });

  test("identifiers survive the round trip exactly, leading zeros and all", async () => {
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: {
        ...FIRST,
        phone: "07512851193",
        gasSafeNumber: "007412",
        idCardNumber: "0060701",
      },
    });

    const stored = await getProfileFor(fixture.engineerUserId);
    assert.equal(stored.phone, "07512851193");
    assert.equal(stored.gasSafeNumber, "007412");
    assert.equal(stored.idCardNumber, "0060701");

    /* And in the database itself, as text rather than as a number. */
    const { rows } = await conn.client.query<{
      phone: string;
      gas: string;
      card: string;
    }>(
      `select phone, gas_safe_number as gas, id_card_number as card
         from engineer_certificate_profile where user_id = $1`,
      [fixture.engineerUserId],
    );
    assert.equal(rows[0].phone, "07512851193");
    assert.equal(rows[0].gas, "007412");
    assert.equal(rows[0].card, "0060701");
  });

  test("an empty profile is a valid thing to save", async () => {
    const result = await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: {},
    });
    assert.equal(result.ok, true);

    const payload = await prefillFor(fixture.jobId);
    assert.equal(
      payload.fields.instCompany,
      "BSCJ (FIXTURE)",
      "an empty profile is no profile, so the business details still apply",
    );
  });

  test("an over-long value is refused and nothing is stored", async () => {
    const result = await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: { ...FIRST, postcode: "W".repeat(40) },
    });
    assert.equal(result.ok, false);
    assert.ok(!result.ok);
    assert.ok(result.problems && result.problems.length > 0);
    assert.equal(await countRows("engineer_certificate_profile"), 0);
  });

  test("writing one is audited by account, never by value", async () => {
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });

    const { rows } = await conn.client.query<{
      kind: string;
      actor: string;
      subject: string;
      detail: Record<string, unknown>;
    }>(
      `select kind, actor_user_id as actor, subject_id as subject, detail
         from audit_event where kind = 'engineer.certificate_profile_saved'`,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].actor, fixture.adminUserId);
    assert.equal(rows[0].subject, fixture.engineerUserId);
    assert.equal(
      JSON.stringify(rows[0].detail).includes("111111"),
      false,
      "the registration number is not copied into the log",
    );
  });
});

describe("the right engineer's details reach the right job", () => {
  test("the assigned engineer's profile fills the installer block", async () => {
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });

    const payload = await prefillFor(fixture.jobId);
    assert.equal(payload.fields.instEngineer, "A. Fixture-Engineer");
    assert.equal(payload.fields.instCompany, "Fixture Gas Ltd");
    assert.equal(payload.fields.instPostcode, "WV1 1AA");
    assert.equal(payload.fields.instTel, "07000000001");
    assert.equal(payload.fields.instGasSafeReg, "111111");
    assert.equal(payload.fields.instIdCard, "222222");
  });

  test("two engineers with different profiles get their own on their own jobs", async () => {
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.otherEngineerUserId,
      profile: SECOND,
    });

    const { rows } = await conn.client.query<{ id: string }>(
      `insert into job
         (reference, idempotency_key, agent_organisation_id, customer_id,
          billing_customer_id, property_id, product_id, source,
          scheduling_method, lifecycle_status, appliance_count,
          price_total_pence, customer_snapshot, property_snapshot,
          price_snapshot, assigned_engineer_id)
       values ('BSCJ-SECONDENG', 'BSCJ-SECONDENG', $1, $2, $2, $3, 'cp12', 'portal',
               'tenant_selected', 'in_progress', 1, 4500,
               '{"name":"Ada Fixture"}'::jsonb,
               '{"postcode":"WV1 1AA"}'::jsonb,
               '{"totalPence":4500}'::jsonb, $4)
       returning id`,
      [
        fixture.organisationId,
        fixture.landlordId,
        fixture.propertyId,
        fixture.otherEngineerUserId,
      ],
    );

    const mine = await prefillFor(fixture.jobId);
    const theirs = await prefillFor(rows[0].id);

    assert.equal(mine.fields.instCompany, "Fixture Gas Ltd");
    assert.equal(theirs.fields.instCompany, "Other Gas Ltd");
    assert.equal(mine.fields.instGasSafeReg, "111111");
    assert.equal(theirs.fields.instGasSafeReg, "999999");
    assert.equal(mine.fields.instIdCard, "222222");
    assert.equal(theirs.fields.instIdCard, "888888");
  });

  test("reassigning the job changes whose details the certificate carries", async () => {
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.otherEngineerUserId,
      profile: SECOND,
    });

    assert.equal((await prefillFor(fixture.jobId)).fields.instCompany, "Fixture Gas Ltd");

    await conn.client.query(
      "update job set assigned_engineer_id = $1 where id = $2",
      [fixture.otherEngineerUserId, fixture.jobId],
    );

    const after = await prefillFor(fixture.jobId);
    assert.equal(
      after.fields.instCompany,
      "Other Gas Ltd",
      "the certificate records who carried out the inspection, not who it was once assigned to",
    );
    assert.equal(after.fields.instIdCard, "888888");
  });

  test("an unassigned job prefills no installer details at all", async () => {
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });
    await conn.client.query(
      "update job set assigned_engineer_id = null where id = $1",
      [fixture.jobId],
    );

    const payload = await prefillFor(fixture.jobId);
    assert.equal(payload.fields.instCompany, "BSCJ (FIXTURE)");
    assert.equal(
      payload.fields.instIdCard,
      undefined,
      "nobody's card number is used when nobody is assigned",
    );
  });

  test("a partial profile leaves its gaps blank and reports them", async () => {
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: { companyName: "Fixture Gas Ltd", gasSafeNumber: "111111" },
    });

    const payload = await prefillFor(fixture.jobId);
    assert.equal(payload.fields.instCompany, "Fixture Gas Ltd");
    assert.equal(payload.fields.instGasSafeReg, "111111");
    assert.equal(
      payload.fields.instPostcode,
      undefined,
      "never completed from BSCJ's own postcode",
    );
    assert.equal(payload.fields.instTel, undefined);
    assert.equal(payload.fields.instIdCard, undefined);

    const ids = payload.missing.map((m) => m.id);
    assert.ok(ids.includes("instPostcode"));
    assert.ok(ids.includes("instIdCard"));
    const gap = payload.missing.find((m) => m.id === "instPostcode");
    assert.match(gap!.reason, /certificate profile/i);
  });

  test("no finding, date or signature is ever prefilled from a profile", async () => {
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });
    const payload = await prefillFor(fixture.jobId);
    for (const forbidden of [
      "certNo",
      "sigDate",
      "coFitted",
      "issuedPrintName",
      "receivedPrintName",
      "app_1_location",
    ]) {
      assert.equal(forbidden in payload.fields, false, forbidden);
    }
  });
});

describe("editing a profile does not reach work already done", () => {
  test("a draft in progress keeps what the engineer typed", async () => {
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });

    const saved = await saveCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      fields: {
        certNo: "TEST-NOT-VALID-0001",
        instEngineer: "A. Fixture-Engineer",
        instCompany: "Fixture Gas Ltd",
        instGasSafeReg: "111111",
        jobAddress: "14 Fixture Street",
        app_1_location: "Kitchen",
      },
      expectedRevision: 0,
    });
    assert.ok(saved.ok);

    /* The office corrects the company afterwards. */
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: { ...FIRST, companyName: "Fixture Gas Ltd (renamed)" },
    });

    const loaded = await loadCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
    });
    assert.ok(loaded.ok);
    assert.equal(
      loaded.draft.fields.instCompany,
      "Fixture Gas Ltd",
      "the stored draft is untouched by a profile edit",
    );
    assert.equal(loaded.draft.revision, saved.revision, "and its revision has not moved");
    assert.equal(loaded.draft.fields.app_1_location, "Kitchen");
  });

  test("a profile edit clears no signature by itself", async () => {
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });

    const saved = await saveCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      fields: { certNo: "TEST-NOT-VALID-0001", instCompany: "Fixture Gas Ltd" },
      expectedRevision: 0,
    });
    assert.ok(saved.ok);
    const signed = await signCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      role: "issued",
      dataUrl: TEST_SIGNATURE_PNG,
      expectedRevision: saved.revision,
    });
    assert.ok(signed.ok);

    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: { ...FIRST, companyName: "Fixture Gas Ltd (renamed)" },
    });

    const loaded = await loadCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
    });
    assert.ok(loaded.ok);
    assert.ok(
      loaded.draft.signatures.issued,
      "the record on the sheet has not changed, so the mark still belongs to it",
    );
  });

  test("but updating the sheet from the profile does clear it", async () => {
    /*
      The other half of the rule. A profile edit changes nothing; **applying**
      it changes an attested field, and the server's own pruning takes the
      mark off and names it — the same path as typing the change by hand.
    */
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });

    const saved = await saveCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      fields: { certNo: "TEST-NOT-VALID-0001", instCompany: "Fixture Gas Ltd" },
      expectedRevision: 0,
    });
    assert.ok(saved.ok);
    const signed = await signCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      role: "issued",
      dataUrl: TEST_SIGNATURE_PNG,
      expectedRevision: saved.revision,
    });
    assert.ok(signed.ok);

    const applied = await saveCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      fields: {
        certNo: "TEST-NOT-VALID-0001",
        instCompany: "Fixture Gas Ltd (renamed)",
      },
      expectedRevision: signed.revision,
    });
    assert.ok(applied.ok);
    assert.deepEqual(applied.cleared, ["issued"]);
    assert.deepEqual(applied.signatures, {});
  });

  test("applying from a stale revision is refused, as any save would be", async () => {
    const saved = await saveCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      fields: { certNo: "TEST-NOT-VALID-0001" },
      expectedRevision: 0,
    });
    assert.ok(saved.ok);

    await saveCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      fields: { certNo: "TEST-NOT-VALID-0001", comments: "From the tablet." },
      expectedRevision: saved.revision,
    });

    const stale = await saveCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      fields: { certNo: "TEST-NOT-VALID-0001", instCompany: "Fixture Gas Ltd" },
      expectedRevision: saved.revision,
    });
    assert.equal(stale.ok, false);
    assert.ok(!stale.ok && stale.conflict);
  });

  test("a submitted certificate is untouched by a later profile edit", async () => {
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });

    const saved = await saveCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      fields: {
        certNo: "TEST-NOT-VALID-0001",
        instEngineer: "A. Fixture-Engineer",
        instCompany: "Fixture Gas Ltd",
        jobAddress: "14 Fixture Street",
        sigDate: "02/10/2026",
        issuedPrintName: "A. Fixture-Engineer",
        app_1_location: "Kitchen",
        ...BOILER_ROW_1,
        coFitted: "yes",
        coTested: "yes",
        chkEmergency: "yes",
        chkTightness: "yes",
        chkPipework: "yes",
        chkBonding: "yes",
      },
      expectedRevision: 0,
    });
    assert.ok(saved.ok);
    const signed = await signCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      role: "issued",
      dataUrl: TEST_SIGNATURE_PNG,
      expectedRevision: saved.revision,
    });
    assert.ok(signed.ok);

    const submitted = await submitCertificateDraft({
      session: engineer(),
      jobId: fixture.jobId,
      bytes: SPECIMEN,
      filename: "TEST-NOT-VALID-certificate.pdf",
      submissionKey: "profile-immutability",
    });
    assert.ok(submitted.ok);

    const before = await conn.client.query<{
      size_bytes: number;
      blob_key: string;
      sent_at: string | null;
    }>("select size_bytes, blob_key, sent_at from document where id = $1", [
      submitted.documentId,
    ]);

    /* The office changes the company name afterwards. */
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: { ...FIRST, companyName: "Fixture Gas Ltd (renamed)" },
    });

    const after = await conn.client.query<{
      size_bytes: number;
      blob_key: string;
      sent_at: string | null;
    }>("select size_bytes, blob_key, sent_at from document where id = $1", [
      submitted.documentId,
    ]);

    assert.deepEqual(
      after.rows,
      before.rows,
      "the document already with the office is exactly as it was",
    );
    assert.equal(
      await countRows("certificate"),
      0,
      "and nothing was issued by any of this",
    );
  });
});

describe("access rules the profile does not change", () => {
  test("an engineer not on the job still cannot read its draft", async () => {
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.otherEngineerUserId,
      profile: SECOND,
    });

    const loaded = await loadCertificateDraft({
      session: otherEngineer(),
      jobId: fixture.jobId,
    });
    assert.equal(loaded.ok, false, "a profile grants nothing");
  });

  test("a suspended engineer's profile is still editable and still reaches nothing", async () => {
    /*
      Suspension is an authentication decision and this is certificate detail.
      BSCJ can tidy a suspended engineer's record; what stops it reaching a
      certificate is that the account cannot sign in or hold a job, which is
      decided elsewhere and is untouched here.
    */
    await conn.client.query(
      "update app_user set is_active = false where id = $1",
      [fixture.engineerUserId],
    );

    const result = await saveEngineerProfile({
      session: admin(),
      userId: fixture.engineerUserId,
      profile: FIRST,
    });
    assert.equal(result.ok, true);

    const listed = await listEngineers(admin());
    const mine = listed?.find((e) => e.id === fixture.engineerUserId);
    assert.equal(mine?.isActive, false, "and the screen says so");
  });

  test("deleting an account takes its profile and leaves its certificates", async () => {
    await saveEngineerProfile({
      session: admin(),
      userId: fixture.otherEngineerUserId,
      profile: SECOND,
    });
    assert.equal(await countRows("engineer_certificate_profile"), 1);

    await conn.client.query("delete from app_user where id = $1", [
      fixture.otherEngineerUserId,
    ]);

    assert.equal(
      await countRows("engineer_certificate_profile"),
      0,
      "the profile goes with the account it describes",
    );
    assert.ok(
      (await countRows("document")) > 0,
      "documents are untouched — a drawn certificate carries its own copy",
    );
  });
});
