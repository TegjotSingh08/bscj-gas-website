process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.TZ = "UTC";

import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * Repeat portfolio updates against a real database, with fictional agencies.
 *
 * The same pipeline the upload and confirm actions run (look up, plan, seal the writes, commit), minus the web layer.
 */

const { setDbForTesting } = await import("../../src/lib/db/client");
const { buildImportPlan } = await import("../../src/lib/portfolio/import/plan");
const { envelopeFor, digestFor } = await import("../../src/lib/portfolio/import/envelope");
const { commitImport } = await import("../../src/lib/portfolio/import/commit");
const lookup = await import("../../src/lib/portfolio/import/lookup");
const { parseImportRow } = await import("../../src/lib/portfolio/import/rows");
const { DEFAULT_PROFILE } = await import("../../src/lib/portfolio/import/profile");
const { replaceTenancy } = await import("../../src/lib/portfolio/mutations");
import type { RowValues } from "../../src/lib/portfolio/import/rows";
import type { Resolution } from "../../src/lib/portfolio/import/plan";

let conn: Connection;
let fx: Fixture;
before(async () => {
  await start();
  conn = await connect();
  setDbForTesting(conn.db as never);
});
after(async () => {
  setDbForTesting(null);
  await stop();
});
beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
});

const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);
const count = async (sql: string, params: unknown[] = []) => Number((await q<{ n: string }>(`select count(*) as n from ${sql}`, params))[0].n);

/** Fictional rows. The references are the agency's own, from its (fictional) system. */
const A: RowValues = {
  externalRef: "FX-001", houseOrName: "1", street: "Alder Road", town: "Wolverhampton", postcode: "WV1 1AA",
  landlordName: "Ada Fixture", landlordEmail: "ada@landlord.example.invalid", landlordPhone: "01902 000001", landlordCompany: "Fixture Homes",
  tenantName: "Tess Tenant", tenantEmail: "tess@fixture.example.invalid", tenantPhone: "07700 900001",
};
const B: RowValues = {
  externalRef: "FX-002", houseOrName: "2", street: "Birch Road", town: "Wolverhampton", postcode: "WV1 1AB",
  landlordName: "Bo Fixture", landlordEmail: "bo@fixture.example.invalid", landlordPhone: "01902 000002",
  tenantName: "Ben Tenant", tenantEmail: "ben@fixture.example.invalid",
};
const C: RowValues = {
  externalRef: "FX-003", houseOrName: "3", street: "Cedar Road", town: "Wolverhampton", postcode: "WV1 1AC",
  landlordName: "Cy Fixture", landlordEmail: "cy@fixture.example.invalid", certificateExpiry: "2027-03-01",
};

async function preview(rows: RowValues[], options: { organisationId?: string; source?: string } = {}) {
  const organisationId = options.organisationId ?? fx.organisationId;
  const source = options.source ?? "default";
  const valued = rows.map((values, index) => ({ line: index + 2, values }));
  const existing = (await lookup.lookupExistingByPostcode(organisationId, valued.map((row) => { const parsed = parseImportRow(row.values, DEFAULT_PROFILE); return parsed.ok ? parsed.record.property.postcode : (row.values.postcode ?? ""); })))!;
  const landlords = (await lookup.lookupLandlordsByEmail(organisationId, valued.map((row) => row.values.landlordEmail ?? "")))!;
  const links = (await lookup.lookupLinks(organisationId, source))!;
  const wanted = valued.flatMap((row) => (links.byRef.get(row.values.externalRef ?? "") ? [links.byRef.get(row.values.externalRef ?? "")!.propertyId] : []));
  const existingById = (await lookup.lookupExistingByIds(organisationId, wanted))!;
  const plan = buildImportPlan({ rows: valued, existing, existingLandlordEmails: new Set(landlords.keys()), profile: DEFAULT_PROFILE, links, existingById });
  const mentioned = new Set(plan.rows.flatMap((row) => (row.existingPropertyId ? [row.existingPropertyId] : [])));
  const notInFile = [...links.byProperty.keys()].filter((id) => !mentioned.has(id)).length;
  const envelope = envelopeFor({ organisationId, filename: "export.csv", rows: plan.rows, profileDigest: "p", source, mapping: {}, notInFile });
  return { plan, envelope, notInFile };
}

let importSerial = 0;
async function confirm(
  made: Awaited<ReturnType<typeof preview>>,
  options: { approve?: "safe" | "all" | number[]; organisationId?: string; userId?: string } = {},
) {
  const resolutions = new Map<number, Resolution>();
  for (const row of made.plan.rows) {
    if (row.action !== "conflict") continue;
    const on = options.approve === "all" || (options.approve === "safe" && row.bulkSafe === true) || (Array.isArray(options.approve) && options.approve.includes(row.line));
    if (on) resolutions.set(row.line, "update");
  }
  importSerial += 1;
  const envelope = { ...made.envelope, nonce: `nonce-${importSerial}` };
  return commitImport({
    organisationId: options.organisationId ?? fx.organisationId,
    actorUserId: options.userId ?? fx.agentUserId,
    envelope,
    planDigest: digestFor(envelope, resolutions),
    resolutions,
  });
}

const propertyId = async (house: string, organisationId = fx.organisationId) =>
  (await q<{ id: string }>(`select id from property where agent_organisation_id = $1 and house_or_name = $2`, [organisationId, house]))[0]?.id;
const tenancies = (property: string) =>
  q<{ name: string; ended_on: string | null }>(`select name, to_char(ended_on, 'YYYY-MM-DD') as ended_on from tenancy where property_id = $1 order by created_at, name`, [property]);

async function firstImport(rows = [A, B, C]) {
  const made = await preview(rows);
  assert.deepEqual(made.plan.counts.create, rows.length);
  const done = await confirm(made);
  assert.equal(done.status === "done" || done.status === "partial", true, JSON.stringify(done));
  return done;
}

describe("the first upload and an identical repeat", () => {
  test("a first upload is added and remembered; the same file again is all unchanged, with nothing written or repeated", async () => {
    const done = await firstImport();
    assert.deepEqual(["created" in done && done.created, await count("property where agent_organisation_id = $1 and id <> $2", [fx.organisationId, fx.propertyId])], [3, 3]);
    assert.equal(await count("property_import_link where agent_organisation_id = $1", [fx.organisationId]), 3);
    assert.equal((await q<{ source: string }>(`select source from portfolio_import`))[0].source, "default");

    const before = [await count("tenancy"), await count("customer"), await count("compliance_cycle"), await count("activity")];
    const again = await preview([A, B, C]);
    assert.deepEqual(again.plan.counts, { create: 0, duplicate_in_file: 0, conflict: 0, unchanged: 3, needs_review: 0, error: 0 });
    const repeated = await confirm(again);
    assert.equal("created" in repeated && repeated.created + repeated.updated + repeated.failed, 0);
    assert.deepEqual([await count("tenancy"), await count("customer"), await count("compliance_cycle"), await count("activity")], before);
    assert.equal(await count("property_import_link"), 3);
  });

  test("importing a portfolio books nothing and sends nothing", async () => {
    const jobs = await count("job");
    const emails = await count("outbound_email");
    await firstImport();
    assert.deepEqual([await count("job"), await count("outbound_email")], [jobs, emails]);
  });
});

describe("a later export: new property, contact correction, tenant replacement", () => {
  test("safe changes are approved together; a new property is added; blank cells erase nothing", async () => {
    await firstImport();
    const D: RowValues = { externalRef: "FX-004", houseOrName: "4", street: "Dale Road", town: "Wolverhampton", postcode: "WV1 1AD", landlordName: "Di Fixture", landlordEmail: "di@fixture.example.invalid" };
    const next = await preview([
      { ...A, landlordPhone: "01902 999999", landlordCompany: "" }, // contact correction; blank company must not erase
      { ...B, tenantName: "Bea Newtenant", tenantEmail: "bea@fixture.example.invalid" }, // a different person
      C,
      D,
    ]);
    assert.equal(next.plan.counts.create, 1);
    assert.equal(next.plan.counts.conflict, 2);
    assert.ok(next.plan.rows.filter((row) => row.action === "conflict").every((row) => row.bulkSafe === true), "both are plain changes with no open work");
    const aRow = next.plan.rows[0];
    assert.deepEqual(aRow.conflicts?.map((c) => [c.key, c.status]), [["landlord_details", "safe"]]);
    assert.match(aRow.conflicts![0].current, /01902 000001/);
    assert.match(aRow.conflicts![0].incoming, /01902 999999/);

    const done = await confirm(next, { approve: "safe" });
    assert.deepEqual(["created" in done && [done.created, done.updated], await count("property where agent_organisation_id = $1", [fx.organisationId])], [[1, 2], 5]);

    const [ada] = await q<{ phone: string; company: string }>(`select phone, company from customer where email = 'ada@landlord.example.invalid'`);
    assert.equal(ada.phone, "01902 999999");
    assert.equal(ada.company, "Fixture Homes", "a blank cell never erased the company");

    const b = (await propertyId("2"))!;
    assert.deepEqual(await tenancies(b), [
      { name: "Ben Tenant", ended_on: new Date().toISOString().slice(0, 10) },
      { name: "Bea Newtenant", ended_on: null },
    ]);
    assert.equal(await count("tenancy where property_id = $1 and ended_on is null", [b]), 1);

    const stored = (await q<{ result: { rows: { outcome: string; changes?: { field: string; from: string; to: string }[]; address?: string; reference?: string }[] } }>(`select result from portfolio_import order by created_at desc limit 1`))[0].result;
    const updated = stored.rows.filter((row) => row.outcome === "updated");
    assert.equal(updated.length, 2);
    assert.ok(updated.every((row) => row.address && row.reference && (row.changes?.length ?? 0) > 0), "the history says what changed, with old and new values");
  });

  test("a file that leaves cells blank changes nothing, and a missing property is left exactly as it is", async () => {
    await firstImport();
    const blank = await preview([{ ...A, landlordPhone: "", landlordCompany: "", tenantName: "", tenantEmail: "", tenantPhone: "" }, C]);
    assert.equal(blank.notInFile, 1, "B is not in this file, and that is reported");
    assert.deepEqual([blank.plan.counts.conflict, blank.plan.counts.unchanged, blank.plan.counts.create], [0, 2, 0]);
    await confirm(blank);
    const b = (await propertyId("2"))!;
    assert.deepEqual(await tenancies(b), [{ name: "Ben Tenant", ended_on: null }]);
    assert.equal((await q<{ occupancy_status: string }>(`select occupancy_status from property where id = $1`, [b]))[0].occupancy_status, "unconfirmed");
    assert.equal(await count("property where id = $1 and is_active", [b]), 1);
    assert.equal((await q<{ phone: string }>(`select phone from customer where email = 'ada@landlord.example.invalid'`))[0].phone, "01902 000001");
  });
});

describe("an old export cannot overwrite a newer manual correction", () => {
  test("a correction made here since the last import survives the same, older file", async () => {
    await firstImport();
    await q(`update customer set phone = '01902 555555' where email = 'ada@landlord.example.invalid'`);
    const b = (await propertyId("2"))!;
    assert.equal((await replaceTenancy(fx.organisationId, b, { name: "Sam Manual", email: null, phone: null, startedOn: null, notes: null } as never, fx.agentUserId)).status, "ok");

    const old = await preview([A, B, C]);
    assert.deepEqual([old.plan.counts.conflict, old.plan.counts.unchanged], [0, 3], "both differences are the file being older, not a change");
    const notes = old.plan.rows.flatMap((row) => row.staleNotes ?? []).join(" ");
    assert.match(notes, /older than/);
    await confirm(old, { approve: "all" });
    assert.equal((await q<{ phone: string }>(`select phone from customer where email = 'ada@landlord.example.invalid'`))[0].phone, "01902 555555");
    assert.equal((await tenancies(b)).filter((t) => t.ended_on === null)[0].name, "Sam Manual");
  });

  test("when the export has moved on and a person has also edited, it is for review, not for bulk approval", async () => {
    await firstImport();
    await q(`update customer set phone = '01902 555555' where email = 'ada@landlord.example.invalid'`);
    const both = await preview([{ ...A, landlordPhone: "01902 777777" }, B, C]);
    const row = both.plan.rows[0];
    assert.equal(row.action, "conflict");
    assert.equal(row.bulkSafe, false);
    assert.equal(row.conflicts![0].status, "review");
    await confirm(both, { approve: "safe" });
    assert.equal((await q<{ phone: string }>(`select phone from customer where email = 'ada@landlord.example.invalid'`))[0].phone, "01902 555555", "not approved, so untouched");
  });
});

describe("an export with one combined address column", () => {
  test("a repeat upload finds the held property by what the row parses to, not by a postcode cell", async () => {
    const combined = (ref: string, phone: string): RowValues => ({
      externalRef: ref, fullAddress: "12 Combined Road, Wolverhampton, WV9 9ZA",
      landlordName: "Ann Combined", landlordEmail: "ann@combined.example.invalid", landlordPhone: phone,
    } as RowValues);
    const first = await preview([combined("CB-1", "01902 700001")]);
    assert.equal(first.plan.counts.create, 1);
    await confirm(first);
    const again = await preview([combined("CB-1", "01902 700001")]);
    assert.deepEqual([again.plan.counts.create, again.plan.counts.unchanged], [0, 1]);
  });
});

describe("matching is never guessed", () => {
  test("two different references on one address are held, not merged", async () => {
    const made = await preview([{ ...A, externalRef: "FX-101" }, { ...A, externalRef: "FX-102", tenantName: "Flat Two Tenant" }]);
    assert.deepEqual([made.plan.counts.needs_review, made.plan.counts.create], [2, 0]);
    assert.match(made.plan.rows[0].reviewReasons![0], /flat/i);
    assert.equal(made.envelope.writes.length, 0);
  });

  test("one reference on two addresses is held, and a reference pointed at another property is held", async () => {
    await firstImport();
    const twice = await preview([{ ...B, externalRef: "FX-001" }]);
    // FX-001 belongs to A's address, but this row is B's address.
    assert.equal(twice.plan.counts.needs_review, 1);
    assert.match(twice.plan.rows[0].reviewReasons![0], /belongs to/);
    const dup = await preview([A, { ...C, externalRef: "FX-001" }]);
    assert.ok(dup.plan.counts.needs_review >= 1);
    const relinked = await preview([{ ...A, externalRef: "FX-999" }]);
    assert.match(relinked.plan.rows[0].reviewReasons![0], /already linked to reference FX-001/);
  });

  test("a retyped address with the same reference is not a new property and is not changed", async () => {
    await firstImport();
    const moved = await preview([{ ...A, houseOrName: "1a" }]);
    assert.equal(moved.plan.counts.create, 0);
    assert.equal(moved.plan.counts.needs_review, 1);
    assert.equal(await count("property where agent_organisation_id = $1", [fx.organisationId]), 4);
  });

  test("another agency uploading the same references and addresses sees none of this agency's records", async () => {
    await firstImport();
    const other = await preview([A, B], { organisationId: fx.otherOrganisationId });
    assert.equal(other.plan.counts.create, 2, "its own portfolio is empty");
    assert.equal(other.notInFile, 0);
    await confirm(other, { organisationId: fx.otherOrganisationId, userId: fx.otherAgentUserId });
    assert.equal(await count("property where agent_organisation_id = $1", [fx.otherOrganisationId]), 2);
    assert.equal(await count("property_import_link where agent_organisation_id = $1", [fx.organisationId]), 3, "the first agency's links are unchanged");
    const mine = await lookup.listImports(fx.organisationId);
    const theirs = await lookup.listImports(fx.otherOrganisationId);
    assert.deepEqual([mine.length, theirs.length], [1, 1]);
    assert.equal(await lookup.getImport(fx.organisationId, theirs[0].id), null, "another agency's import is not readable");
  });

  test("a different source keeps its own references and memory", async () => {
    await firstImport();
    const other = await preview([A], { source: "second-system" });
    assert.equal(other.plan.rows[0].action, "unchanged", "matched by address, no last-imported values for this source yet");
    const reference = await preview([{ ...A, externalRef: "OTHER-1" }], { source: "second-system" });
    assert.equal(reference.plan.counts.needs_review, 0);
  });
});

describe("what an import will not touch", () => {
  test("a certificate date recorded from a job is never replaced by a file; an imported one can be", async () => {
    await firstImport();
    const c = (await propertyId("3"))!;
    const next = await preview([{ ...C, certificateExpiry: "2028-01-01" }]);
    assert.equal(next.plan.rows[0].conflicts![0].applicable, true);
    await q(`update compliance_cycle set established_by_job_id = $1 where property_id = $2 and status = 'active'`, [fx.jobId, c]);
    const authoritative = await preview([{ ...C, certificateExpiry: "2028-01-01" }]);
    const conflict = authoritative.plan.rows[0].conflicts![0];
    assert.deepEqual([conflict.key, conflict.applicable], ["certificate", false]);
    await confirm(authoritative, { approve: "all" });
    assert.equal((await q<{ d: string }>(`select to_char(due_date, 'YYYY-MM-DD') d from compliance_cycle where property_id = $1 and status = 'active'`, [c]))[0].d, "2027-03-01");
  });

  test("a changed date applies on its own: it does not end the tenancy the row also carries", async () => {
    await firstImport([{ ...A, certificateExpiry: "2027-05-01" }]);
    const a = (await propertyId("1"))!;
    const next = await preview([{ ...A, certificateExpiry: "2027-09-01" }]);
    assert.deepEqual(next.plan.rows[0].applyKeys, ["certificate"]);
    await confirm(next, { approve: "safe" });
    assert.deepEqual(await tenancies(a), [{ name: "Tess Tenant", ended_on: null }]);
    assert.equal(await count("compliance_cycle where property_id = $1", [a]), 2, "the old position is kept as history");
  });

  test("a tenant change on a property with an open job is never approved in bulk, and says so", async () => {
    await firstImport();
    const a = (await propertyId("1"))!;
    await q(`update job set property_id = $1 where id = $2`, [a, fx.jobId]);
    await q(`update job set lifecycle_status = 'scheduled' where id = $1`, [fx.jobId]);
    const next = await preview([{ ...A, tenantName: "Una Newer", tenantEmail: "una@fixture.example.invalid" }, B, C]);
    const conflict = next.plan.rows[0].conflicts![0];
    assert.deepEqual([conflict.key, conflict.affectsOpenJobs, next.plan.rows[0].bulkSafe], ["tenant_replace", true, false]);
    assert.match(conflict.effect, /open job/);
    await confirm(next, { approve: "safe" });
    assert.equal((await tenancies(a)).filter((t) => t.ended_on === null)[0].name, "Tess Tenant");
  });

  test("issued invoices, certificates and jobs are not rewritten by an update", async () => {
    await firstImport();
    const snapshot = async () => JSON.stringify([await q(`select * from job order by id`), await q(`select * from invoice order by id`), await q(`select * from certificate order by id`)]);
    const before = await snapshot();
    const next = await preview([{ ...A, landlordPhone: "01902 111111", tenantName: "Una Newer" }, B, C]);
    await confirm(next, { approve: "all" });
    assert.equal(await snapshot(), before);
  });
});

describe("a record that changes between preview and apply", () => {
  test("the approval is not applied to what is there now", async () => {
    await firstImport();
    const next = await preview([{ ...B, tenantName: "Bea Newtenant", tenantEmail: "bea@fixture.example.invalid" }]);
    assert.equal(next.plan.rows[0].action, "conflict");
    const b = (await propertyId("2"))!;
    await replaceTenancy(fx.organisationId, b, { name: "Sam Manual", email: null, phone: null, startedOn: null, notes: null } as never, fx.agentUserId);
    const done = await confirm(next, { approve: "all" });
    assert.ok("skipped" in done && done.skipped === 1 && done.updated === 0);
    assert.equal((await tenancies(b)).filter((t) => t.ended_on === null)[0].name, "Sam Manual");
  });

  test("an unticked change is left alone, and the same difference is offered again next time", async () => {
    await firstImport();
    const next = await preview([{ ...A, landlordPhone: "01902 222222" }]);
    await confirm(next, { approve: [] });
    assert.equal((await q<{ phone: string }>(`select phone from customer where email = 'ada@landlord.example.invalid'`))[0].phone, "01902 000001");
    const again = await preview([{ ...A, landlordPhone: "01902 222222" }]);
    assert.equal(again.plan.counts.conflict, 1);
  });

  test("two confirmations of one preview write once", async () => {
    const made = await preview([A]);
    const envelope = { ...made.envelope, nonce: "same-preview" };
    const resolutions = new Map<number, Resolution>();
    const run = () => commitImport({ organisationId: fx.organisationId, actorUserId: fx.agentUserId, envelope, planDigest: digestFor(envelope, resolutions), resolutions });
    const [first, second] = await Promise.all([run(), run()]);
    assert.deepEqual([first.status, second.status].sort(), ["already_submitted", "done"]);
    assert.equal(await count("property where agent_organisation_id = $1", [fx.organisationId]), 2);
  });
});
