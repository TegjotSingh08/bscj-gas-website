process.env.AUTH_SECRET = "an-integration-test-secret-of-sufficient-length";
process.env.TZ = "UTC";

import { test, describe, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { connect, reset, start, stop, type Connection } from "../support/disposable-postgres";
import { seed, type Fixture } from "../support/fixtures";

/**
 * An agency taking its records out, through the real routes, guards and store.
 *
 * What these protect: one agency never receives another's row or file whatever
 * the address says; only released certificates leave; a gap is a refusal and
 * never a smaller ZIP; and the only thing a download writes is one audit line
 * with counts in it.
 */

const dir = mkdtempSync(path.join(tmpdir(), "bscj-records-"));
process.env.BSCJ_DOCUMENT_STORE = "local";
process.env.BSCJ_DOCUMENT_DIR = dir;

/** Whose token the request carries. Everything after the token is the real thing. */
let signedInAs: string | null = null;
mock.module("@/auth", { namedExports: { auth: async () => (signedInAs ? { user: { id: signedInAs, sessionVersion: 0 } } : null) } });

const { setDbForTesting } = await import("../../src/lib/db/client");
const { newDocumentKey } = await import("../../src/lib/storage/documents");
const { CERTIFICATE_LIMITS, REGISTER_HEADINGS } = await import("../../src/lib/export/rows");
const { parseCsv } = await import("../../src/lib/portfolio/import/csv");
const portalRegister = await import("../../src/app/api/portal/records/register/route");
const portalCertificates = await import("../../src/app/api/portal/records/certificates/route");
const officeRegister = await import("../../src/app/api/admin/organisations/[id]/records/register/route");
const officeCertificates = await import("../../src/app/api/admin/organisations/[id]/records/certificates/route");

let conn: Connection;
let fx: Fixture;
before(async () => {
  await start();
  conn = await connect();
  setDbForTesting(conn.db as never);
});
after(async () => {
  setDbForTesting(null);
  rmSync(dir, { recursive: true, force: true });
  await stop();
});
beforeEach(async () => {
  await reset(conn);
  fx = await seed(conn);
  setDbForTesting(conn.db as never);
  signedInAs = fx.agentUserId;
});

const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => conn.client.query(sql, params).then((r) => r.rows as T[]);
const req = (query = "", headers: Record<string, string> = {}) => new Request(`https://fixture.example.invalid/x${query}`, { headers });
const register = (query = "", headers = {}) => portalRegister.GET(req(query, headers));
const zip = (query = "", headers = {}) => portalCertificates.GET(req(query, headers));
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const audits = () => q<{ kind: string; actor_user_id: string; subject_id: string; detail: unknown }>(`select kind, actor_user_id, subject_id, detail from audit_event where kind like 'export.%' order by created_at`);
const text = async (r: Response) => Buffer.from(await r.arrayBuffer()).toString("utf8");

async function rows(response: Response) {
  assert.equal(response.status, 200);
  const parsed = parseCsv(new Uint8Array(await response.arrayBuffer()));
  assert.ok(parsed.ok || parsed.problem.kind === "empty", JSON.stringify(parsed));
  return parsed.ok ? parsed.table.rows.map((row) => Object.fromEntries(REGISTER_HEADINGS.map((h, i) => [h, row[i]!]))) : [];
}

let n = 0;
async function property(organisationId: string, houseOrName: string, landlord = "Zed Landlord") {
  const [c] = await q<{ id: string }>(`insert into customer (agent_organisation_id, type, name) values ($1, 'landlord', $2) returning id`, [organisationId, landlord]);
  const [p] = await q<{ id: string }>(`insert into property (agent_organisation_id, customer_id, house_or_name, street, postcode) values ($1, $2, $3, 'Export Road', 'WV2 2BB') returning id`, [organisationId, c!.id, houseOrName]);
  return { propertyId: p!.id, landlordId: c!.id };
}
/** A released certificate and its stored file. Prior state, so written directly. */
async function released(organisationId: string, home: { propertyId: string; landlordId: string }, over: { date?: string; number?: string; status?: string; version?: number; size?: number; stored?: boolean } = {}) {
  n += 1;
  const number = over.number ?? `C-${n}`;
  const [j] = await q<{ id: string }>(
    `insert into job (reference, idempotency_key, agent_organisation_id, customer_id, billing_customer_id, property_id, product_id, source, scheduling_method, lifecycle_status, price_total_pence, customer_snapshot, property_snapshot, price_snapshot)
     values ($1, $1, $2, $3, $3, $4, 'cp12', 'portal', 'tenant_selected', 'completed', 4500, '{}', '{}', '{}') returning id`,
    [`BSCJ-EX${n}`, organisationId, home.landlordId, home.propertyId],
  );
  const key = newDocumentKey();
  const body = Buffer.from(`%PDF-1.4 ${number} %%EOF`);
  if (over.stored !== false) writeFileSync(path.join(dir, key), body);
  const [d] = await q<{ id: string }>(`insert into document (job_id, agent_organisation_id, kind, filename, blob_key, content_type, size_bytes) values ($1, $2, 'certificate', 'x.pdf', $3, 'application/pdf', $4) returning id`, [j!.id, organisationId, key, over.size ?? body.length]);
  await q(
    `insert into certificate (job_id, property_id, agent_organisation_id, certificate_number, version, status, inspection_date, next_due_date, document_id) values ($1, $2, $3, $4, $5, $6, $7, '2027-11-30', $8)`,
    [j!.id, home.propertyId, organisationId, number, over.version ?? 1, over.status ?? "issued", over.date ?? "2026-12-01", d!.id],
  );
  return { key, number };
}
async function names(response: Response): Promise<string> {
  assert.equal(response.status, 200, `${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const file = path.join(dir, `out-${(n += 1)}.zip`);
  writeFileSync(file, bytes);
  if (!spawnSync("unzip", ["-v"]).error) assert.match(execFileSync("unzip", ["-t", file], { encoding: "utf8" }), /No errors detected/);
  return bytes.toString("utf8");
}

describe("the property register", () => {
  test("has every property once per service, awkward names intact, and no tenant or access detail", async () => {
    const awkward = '=HYPERLINK("http://x"), Zoë\r\n"Müller"';
    const home = await property(fx.organisationId, '1, "Rose" Cottage', awkward);
    await q(`update property set access_notes = 'Key under the synthetic pot' where id = $1`, [home.propertyId]);
    await q(`insert into tenancy (property_id, name, email, phone) values ($1, 'Private Tenant', 't@fixture.example.invalid', '07700900123')`, [home.propertyId]);
    await q(`insert into property_import_link (agent_organisation_id, source, property_id, external_ref) values ($1, 'default', $2, 'PR-77')`, [fx.organisationId, home.propertyId]);
    await q(`insert into compliance_cycle (property_id, agent_organisation_id, product_id, inspection_date, due_date, due_date_source) values ($1, $2, 'cp12', '2026-12-01', '2027-11-30', 'manual'), ($1, $2, 'boiler-service', null, '2027-03-01', 'manual')`, [home.propertyId, fx.organisationId]);
    await released(fx.organisationId, home, { number: "OLD-1", status: "superseded" });
    await released(fx.organisationId, home, { number: "NEW-1" });

    const response = await register();
    assert.equal(response.headers.get("content-type"), "text/csv; charset=utf-8");
    assert.match(response.headers.get("content-disposition")!, /^attachment; filename="property-register-northgate-lettings-fixture-\d{4}-\d\d-\d\d\.csv"$/);
    const copy = response.clone();
    const all = await rows(response);
    const mine = all.filter((r) => r.Street === "Export Road");
    assert.deepEqual(mine.map((r) => [r.Service, r["Renewal date on file"], r["Last inspection date"], r["Latest certificate number"], r["Work in hand"]]), [
      ["Gas Safety Certificate (CP12)", "2027-11-30", "2026-12-01", "NEW-1", "No"],
      ["Annual Boiler Service", "2027-03-01", "", "", "No"],
    ]);
    assert.equal(mine[0]!["Landlord name"], `'${awkward}`);
    assert.equal(mine[0]!["Property number or name"], '1, "Rose" Cottage');
    assert.equal(mine[0]!["Property reference"], "PR-77");
    assert.equal(all.find((r) => r.Street === "Fixture Street")!["Job reference"], fx.jobReference);
    assert.doesNotMatch(await text(copy), /Private Tenant|t@fixture|07700900123|synthetic pot|compliant|\bvalid\b|\bsafe\b/i);
  });

  test("an agency with nothing gets the headings alone", async () => {
    signedInAs = fx.otherAgentUserId;
    const response = await register();
    assert.equal(response.status, 200);
    assert.equal((await text(response)).trim().split("\r\n").length, 1);
  });

  test("another agency's id in the address changes nothing", async () => {
    await property(fx.otherOrganisationId, "Rival House");
    const plain = await text(await register());
    assert.equal(await text(await register(`?organisationId=${fx.otherOrganisationId}&agency=${fx.otherOrganisationId}&id=${fx.otherOrganisationId}`)), plain);
    assert.doesNotMatch(plain, /Rival/);
    signedInAs = fx.otherAgentUserId;
    const theirs = await rows(await register());
    assert.deepEqual(theirs.map((r) => r["Property number or name"]), ["Rival House"]);
  });
});

describe("the certificates", () => {
  test("only released ones, only theirs, with superseded versions named as such", async () => {
    const home = await property(fx.organisationId, "Zoë/1");
    await released(fx.organisationId, home, { number: "OLD-1", status: "superseded" });
    await released(fx.organisationId, home, { number: "OLD-1", version: 2 });
    await released(fx.otherOrganisationId, await property(fx.otherOrganisationId, "Rival House"), { number: "RIVAL-1" });
    // The fixture job has two uploads nobody released; send one back as the office would.
    await q(`update document set returned_at = now(), return_reason = 'Fixture' where id = $1`, [fx.documentIds[0]]);

    const response = await zip(`?organisationId=${fx.otherOrganisationId}`);
    assert.equal(response.headers.get("content-type"), "application/zip");
    const all = await names(response);
    assert.match(all, /Zoë-1 Export Road, WV2 2BB - CP12 - 2026-12-01 - OLD-1 SUPERSEDED\.pdf/);
    assert.match(all, /OLD-1 version 2\.pdf/);
    assert.doesNotMatch(all, /RIVAL|Rival|Fixture Street/);
    assert.deepEqual((await audits()).map((a) => a.detail), [{ certificates: 2 }]);
  });

  test("by date and by landlord, and another agency's landlord is not found", async () => {
    const a = await property(fx.organisationId, "A House");
    const b = await property(fx.organisationId, "B House");
    await released(fx.organisationId, a, { number: "AAA", date: "2025-06-01" });
    await released(fx.organisationId, a, { number: "BBB", date: "2026-06-01" });
    await released(fx.organisationId, b, { number: "CCC", date: "2026-06-01" });
    const has = async (query: string) => {
      const s = await names(await zip(query));
      return ["AAA", "BBB", "CCC"].filter((c) => s.includes(c)).join();
    };
    assert.equal(await has("?from=2026-06-01&to=2026-06-01"), "BBB,CCC");
    assert.equal(await has(`?from=&to=&landlord=${a.landlordId}`), "AAA,BBB");
    assert.equal(await has(`?to=2025-12-31&landlord=${a.landlordId}`), "AAA");

    const rival = await property(fx.otherOrganisationId, "Rival House");
    const [theirs, nobodys] = await Promise.all([zip(`?landlord=${rival.landlordId}`), zip("?landlord=00000000-0000-4000-8000-000000000000")]);
    assert.deepEqual([theirs.status, nobodys.status], [404, 404]);
    assert.equal(await text(theirs), await text(nobodys));
    assert.equal((await zip("?from=2026-02-30")).status, 400);
    assert.equal((await zip("?from=2030-01-01")).status, 404, "nothing in range is said, not an empty ZIP");
  });

  test("one unreadable file refuses the whole download and names it, escaped", async () => {
    const home = await property(fx.organisationId, "1 & Sons");
    await released(fx.organisationId, home, { number: "GOOD" });
    const gone = await released(fx.organisationId, home, { number: "GONE&<b>" });
    unlinkSync(path.join(dir, gone.key));
    const response = await zip();
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("content-disposition"), null);
    const page = await text(response);
    assert.match(page, /1 &#38; Sons Export Road, WV2 2BB - CP12 - 2026-12-01 - GONE/);
    assert.doesNotMatch(page, /<b>|GOOD|doc_/);
    assert.deepEqual(await audits(), [], "nothing was downloaded, so nothing says it was");

    await q(`update certificate set document_id = null where certificate_number like 'GONE%'`);
    assert.equal((await zip()).status, 503, "a certificate with no file at all is a gap too");
  });

  test("the limits are refused before anything is read, with how to narrow", async () => {
    const home = await property(fx.organisationId, "Big House");
    await released(fx.organisationId, home, { size: CERTIFICATE_LIMITS.bytes + 1, stored: false });
    const big = await zip();
    assert.equal(big.status, 413);
    assert.match(await text(big), /shorter range of dates, or one landlord/);

    await q(`update document set size_bytes = 10`);
    await q(
      `insert into certificate (job_id, property_id, agent_organisation_id, certificate_number, status, inspection_date, next_due_date, document_id)
       select job_id, property_id, agent_organisation_id, 'MANY-' || i, 'issued', inspection_date, next_due_date, document_id from certificate, generate_series(1, $1::int) i`,
      [CERTIFICATE_LIMITS.files],
    );
    const many = await zip();
    assert.equal(many.status, 413);
    assert.match(await text(many), /151 certificates/);
    assert.deepEqual(await audits(), []);
  });
});

describe("who may ask", () => {
  const all = () => [register(), zip(), officeRegister.GET(req(), at(fx.organisationId)), officeCertificates.GET(req(), at(fx.organisationId))];
  const statuses = async () => (await Promise.all(all())).map((r) => r.status);

  test("nobody signed out, no engineer, and an agency not through the office's address", async () => {
    await released(fx.organisationId, { propertyId: fx.propertyId, landlordId: fx.landlordId });
    signedInAs = null;
    assert.deepEqual(await statuses(), [401, 401, 401, 401]);
    signedInAs = fx.engineerUserId;
    assert.deepEqual(await statuses(), [404, 404, 404, 404]);
    signedInAs = fx.agentUserId;
    assert.deepEqual(await statuses(), [200, 200, 404, 404]);
    signedInAs = fx.otherAgentUserId;
    assert.deepEqual((await statuses()).slice(2), [404, 404]);
    await q(`update agent_organisation set is_active = false where id = $1`, [fx.organisationId]);
    signedInAs = fx.agentUserId;
    assert.deepEqual((await statuses()).slice(0, 2), [401, 401], "a suspended agency");
  });

  test("the office gets the agency it is looking at, recorded against that agency", async () => {
    await released(fx.organisationId, { propertyId: fx.propertyId, landlordId: fx.landlordId }, { number: "OURS" });
    await released(fx.otherOrganisationId, await property(fx.otherOrganisationId, "Rival House"), { number: "RIVAL-1" });
    signedInAs = fx.adminUserId;
    const [rival] = await rows(await officeRegister.GET(req(), at(fx.otherOrganisationId)));
    assert.equal(rival!["Property number or name"], "Rival House");
    const theirs = await names(await officeCertificates.GET(req(), at(fx.otherOrganisationId)));
    assert.match(theirs, /RIVAL-1/);
    assert.doesNotMatch(theirs, /OURS/);
    for (const id of ["00000000-0000-4000-8000-000000000000", "nonsense"]) assert.equal((await officeRegister.GET(req(), at(id))).status, 404);
    assert.deepEqual(await audits(), [
      { kind: "export.register", actor_user_id: fx.adminUserId, subject_id: fx.otherOrganisationId, detail: { properties: 1, rows: 1 } },
      { kind: "export.certificates", actor_user_id: fx.adminUserId, subject_id: fx.otherOrganisationId, detail: { certificates: 1 } },
    ]);
    assert.deepEqual((await Promise.all([register(), zip()])).map((r) => r.status), [404, 404], "the portal's address is the agency's own");
  });

  test("another website is refused before anything is read or recorded", async () => {
    for (const site of ["cross-site", "same-site"]) {
      assert.equal((await register("", { "sec-fetch-site": site })).status, 403);
      assert.equal((await zip("", { "sec-fetch-site": site })).status, 403);
    }
    assert.deepEqual(await audits(), []);
    assert.equal((await register("", { "sec-fetch-site": "same-origin" })).status, 200);
  });

  test("every answer is private, and a download writes one audit line and nothing else", async () => {
    await released(fx.organisationId, { propertyId: fx.propertyId, landlordId: fx.landlordId });
    const count = async () => (await q(`select (select count(*) from activity) a, (select count(*) from outbound_email) b, (select count(*) from document) c, (select max(updated_at) from job) d, (select max(updated_at) from property) e`))[0];
    const before = await count();
    const answers = [await register(), await zip(), await zip("?from=nonsense")];
    signedInAs = null;
    answers.push(await register());
    for (const r of answers) {
      assert.equal(r.headers.get("cache-control"), "private, no-store, max-age=0");
      assert.equal(r.headers.get("x-content-type-options"), "nosniff");
      assert.equal(r.headers.get("cross-origin-resource-policy"), "same-origin");
    }
    for (const r of answers.slice(0, 2)) assert.match(r.headers.get("content-disposition")!, /^attachment; /);
    assert.deepEqual((await audits()).map((a) => a.kind), ["export.register", "export.certificates"]);
    assert.deepEqual(await count(), before);
  });
});
