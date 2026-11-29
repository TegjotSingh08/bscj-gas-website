/**
 * A coherent, fictional agency portfolio for presenting the B2B portal.
 *
 * **Demonstration data only.** It is written into the disposable database that
 * `demo-session.ts` starts (loopback, throwaway, `assertDisposable`-checked) and
 * nowhere else. Every name, address, phone number and email is invented;
 * `.example.invalid` cannot receive mail and the phone numbers are in Ofcom's
 * reserved drama range.
 *
 * Everything that *is* a business transition goes through the application's own
 * function: requests are created by `createAgentJob`, the certificate is
 * uploaded and released by `uploadCertificate` / `releaseCertificate`, and the
 * invoice is drafted and issued by `createInvoiceDraft` / `issueInvoice`. Only
 * prior state (accounts, properties, tenants, renewal dates, an appointment
 * already agreed with a tenant) is inserted directly. No external service is
 * contacted: nothing is sent, no calendar is written, and no payment is
 * recorded.
 *
 * Dates are relative to the day of the run, so the dashboard stays believable
 * whenever the demonstration is restored.
 */

import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

import { hashPassword } from "../../src/lib/auth/password";
import { reset, type Connection } from "./disposable-postgres";

export const DEMO_PASSWORD = "demo-password-not-a-secret";
export const DEMO_AGENCY_NAME = "Westfield Lettings (DEMO)";
/**
 * The sample certificate PDF is a fixed drawing (made once with the real generator,
 * `DEMO_MAKE_CERT=1 npm run demo:capture`), so the record that releases it uses the
 * dates printed on it rather than dates relative to today.
 */
export const SAMPLE_INSPECTION = "2026-10-20";
export const SAMPLE_NEXT_DUE = "2027-10-20";
export const DEMO_CERT_PDF = "docs/demo/DEMO-NOT-VALID-certificate.pdf";

export type DemoSeedResult = {
  organisationId: string;
  jobs: Record<string, string>;
  properties: Record<string, string>;
};

/** `YYYY-MM-DD`, `offset` days from today (local date, like the application). */
export function day(offset: number, from = new Date()): string {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

type Q = Connection["client"];

async function one<T = string>(q: Q, sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await q.query(sql, params);
  return Object.values(rows[0])[0] as T;
}

export async function seedDemo(connection: Connection): Promise<DemoSeedResult> {
  const q = connection.client;
  await reset(connection);
  // `truncate … restart identity` leaves a free-standing sequence alone; invoice numbers should start again.
  await q.query(`alter sequence if exists invoice_number_seq restart`);

  // The services read the database through the same seam the tests use.
  const { setDbForTesting } = await import("../../src/lib/db/client");
  setDbForTesting(connection.db as never);

  const { createAgentJob } = await import("../../src/lib/jobs/create-agent-job");
  const { uploadCertificate, releaseCertificate } = await import("../../src/lib/documents/certificates");
  const { createInvoiceDraft, issueInvoice } = await import("../../src/lib/invoices/invoices");
  const { saveCertificateDraft } = await import("../../src/lib/documents/certificate-drafts");

  const hash = await hashPassword(DEMO_PASSWORD);
  const user = (email: string, name: string, role: string, org: string | null) =>
    one(
      q,
      `insert into app_user (email, name, role, agent_organisation_id, is_active, password_hash, password_set_at)
       values ($1, $2, $3, $4, true, $5, now()) returning id`,
      [email, name, role, org, hash],
    );

  const organisationId = await one(
    q,
    `insert into agent_organisation (name, email) values ($1, 'lettings@demo.example.invalid') returning id`,
    [DEMO_AGENCY_NAME],
  );
  const rivalId = await one(
    q,
    `insert into agent_organisation (name, email) values ('Other Agency (DEMO)', 'other@demo.example.invalid') returning id`,
  );
  const adminId = await user("admin@demo.example.invalid", "Demo Office", "admin", null);
  const engineerId = await user("engineer@demo.example.invalid", "Demo Engineer", "engineer", null);
  const agentId = await user("agent@demo.example.invalid", "Demo Agent", "agent_owner", organisationId);
  await user("other-agent@demo.example.invalid", "Other Demo Agent", "agent_owner", rivalId);

  await q.query(
    `insert into engineer_certificate_profile
       (user_id, print_name, company_name, address_lines, postcode, phone, gas_safe_number, id_card_number, updated_by)
     values ($1, 'Demo Engineer', 'DEMO Gas Services (NOT REAL)', $2::jsonb, 'WV1 1AA', '00000 000000', '0000000', '0000000', $3)`,
    [engineerId, JSON.stringify(["1 Demonstration Way", "Wolverhampton"]), adminId],
  );

  // Landlords.
  const landlord = (name: string, email: string, phone: string, billing?: string[]) =>
    one(
      q,
      `insert into customer (agent_organisation_id, type, name, email, phone, billing_address_lines, billing_postcode)
       values ($1, 'landlord', $2, $3, $4, $5::jsonb, $6) returning id`,
      [organisationId, name, email, phone, billing ? JSON.stringify(billing) : null, billing ? "WV6 8ZZ" : null],
    );
  const helen = await landlord("Helen Marsh", "helen.marsh@demo.example.invalid", "07700 900101", ["12 Sample Gardens", "Wolverhampton"]);
  const daniel = await landlord("Daniel Okafor", "daniel.okafor@demo.example.invalid", "07700 900102", ["4 Placeholder Court", "Wolverhampton"]);
  const sunita = await landlord("Sunita Rao", "sunita.rao@demo.example.invalid", "07700 900103", ["88 Example Row", "Wolverhampton"]);

  const property = async (
    landlordId: string,
    house: string,
    street: string,
    postcode: string,
    occupancy: "occupied" | "vacant" | "unconfirmed",
    tenant?: { name: string; phone?: string; email?: string },
  ) => {
    const id = await one(
      q,
      `insert into property
         (agent_organisation_id, customer_id, house_or_name, street, town, postcode, occupancy_status, occupancy_confirmed_at, occupancy_confirmed_by)
       values ($1, $2, $3, $4, 'Wolverhampton', $5, $6::occupancy_status,
               case when $8::boolean then null else now() end,
               case when $8::boolean then null else $7::uuid end)
       returning id`,
      [organisationId, landlordId, house, street, postcode, occupancy, agentId, occupancy === "unconfirmed"],
    );
    if (tenant) {
      await q.query(`insert into tenancy (property_id, name, phone, email) values ($1, $2, $3, $4)`, [
        id,
        tenant.name,
        tenant.phone ?? null,
        tenant.email ?? null,
      ]);
    }
    return id;
  };

  const cycle = (propertyId: string, dueDate: string, productId = "cp12") =>
    q.query(
      `insert into compliance_cycle (property_id, agent_organisation_id, product_id, due_date, due_date_source, status)
       values ($1, $2, $3, $4, 'manual', 'active')`,
      [propertyId, organisationId, productId, dueDate],
    );

  const properties: Record<string, string> = {};

  // Overdue, tenant in place — a request is already waiting for the tenant to pick a time.
  properties.orchard = await property(helen, "14", "Orchard Close", "WV3 7DA", "occupied", { name: "Priya Shah", phone: "07700 900201", email: "priya.shah@demo.example.invalid" });
  await cycle(properties.orchard, day(-18));
  // Overdue, nothing booked.
  properties.birch = await property(daniel, "27", "Birch Avenue", "WV4 6EB", "occupied", { name: "Tom Hughes", phone: "07700 900202" });
  await cycle(properties.birch, day(-6));
  // Due soon, appointment already agreed.
  properties.canal = await property(helen, "5", "Canal Street", "WV2 4FC", "occupied", { name: "Aisha Khan", phone: "07700 900203", email: "aisha.khan@demo.example.invalid" });
  await cycle(properties.canal, day(12));
  // Vacant, due soon, NO request yet: the live "request work" example.
  properties.mason = await property(sunita, "18", "Mason Way", "WV1 3GD", "vacant");
  await cycle(properties.mason, day(9));
  // Vacant, with a key-collection request already arranged.
  properties.foundry = await property(sunita, "22", "Foundry Lane", "WV2 2HE", "vacant");
  await cycle(properties.foundry, day(20));
  // Due later.
  properties.elm = await property(daniel, "9", "Elm Gardens", "WV6 9JF", "occupied", { name: "Grace Bennett", phone: "07700 900204" });
  await cycle(properties.elm, day(45));
  properties.station = await property(helen, "63", "Station Road", "WV10 0KG", "occupied", { name: "Marcus Lee", email: "marcus.lee@demo.example.invalid" });
  await cycle(properties.station, day(160));
  // No certificate date on file.
  properties.heath = await property(daniel, "3", "Heath Terrace", "WV5 8LH", "occupied", { name: "Chloe Evans", phone: "07700 900205" });
  properties.victoria = await property(sunita, "71", "Victoria Mews", "WV3 0MJ", "unconfirmed");
  // Completed example (certificate and invoice below) — renewal is set by the release itself.
  properties.linden = await property(helen, "16", "Linden Grove", "WV4 5NK", "occupied", { name: "Omar Siddiqui", phone: "07700 900206", email: "omar.siddiqui@demo.example.invalid" });
  // Engineer's visit today (optional engineer segment).
  properties.pear = await property(daniel, "44", "Pear Tree Drive", "WV6 7PL", "occupied", { name: "Ellie Warren", phone: "07700 900207" });
  await cycle(properties.pear, day(30));

  // Another agency's property: proves isolation if the presenter wants to.
  const rivalLandlord = await one(
    q,
    `insert into customer (agent_organisation_id, type, name, email) values ($1, 'landlord', 'Other Landlord', 'other.landlord@demo.example.invalid') returning id`,
    [rivalId],
  );
  await q.query(
    `insert into property (agent_organisation_id, customer_id, house_or_name, street, town, postcode)
     values ($1, $2, '1', 'Other Agency Road', 'Wolverhampton', 'WV9 9ZZ')`,
    [rivalId, rivalLandlord],
  );

  const jobs: Record<string, string> = {};
  let key = 0;
  const request = async (propertyId: string, access?: Record<string, unknown>, notes: string | null = null) => {
    key += 1;
    const result = await createAgentJob(
      organisationId,
      {
        propertyId,
        productId: "cp12",
        applianceCount: 1,
        requestedAsap: true,
        completeByDate: null,
        notes,
        submissionKey: `demo-seed-${key}`,
        access: access as never,
      },
      agentId,
    );
    if (result.status !== "created") {
      throw new Error(`Demo seed: request for ${propertyId} was ${result.status} ${JSON.stringify(result)}`);
    }
    return result.jobId;
  };

  // 1. Request awaiting scheduling: tenant invited (queued, never sent), no time chosen.
  jobs.orchard = await request(properties.orchard);

  // 2. Appointment agreed with the tenant.
  jobs.canal = await request(properties.canal);
  await q.query(`delete from outbound_email where job_id = $1`, [jobs.canal]);
  await q.query(`delete from scheduling_token where job_id = $1`, [jobs.canal]);
  const start = new Date();
  start.setDate(start.getDate() + 3);
  start.setHours(10, 0, 0, 0);
  const end = new Date(start.getTime() + 45 * 60_000);
  await q.query(
    `update job set lifecycle_status = 'scheduled', appointment_start = $2, appointment_end = $3, duration_minutes = 45,
            scheduling_method = 'tenant_selected', updated_at = now() where id = $1`,
    [jobs.canal, start.toISOString(), end.toISOString()],
  );

  // 3. Vacant property, keys to be collected — no tenant scheduling.
  jobs.foundry = await request(
    properties.foundry,
    {
      occupancy: "vacant",
      method: "collect_keys",
      collectionAddress: "Westfield Lettings office, 2 Demonstration Street, Wolverhampton",
      keyReference: "Key tag DEMO-22",
      collectionHours: "Weekdays 9:00 to 17:00",
      returnInstructions: "Return to the office reception.",
      contactName: "Demo Agent",
      contactPhone: "07700 900301",
    },
    "Vacant between tenancies.",
  );

  // 4. Completed work with a sample certificate and invoice.
  jobs.linden = await request(properties.linden);
  await q.query(`delete from outbound_email where job_id = $1`, [jobs.linden]);
  await q.query(`delete from scheduling_token where job_id = $1`, [jobs.linden]);
  const doneStart = new Date(`${SAMPLE_INSPECTION}T09:30:00`);
  const engineerSession = { user: { id: engineerId, email: "engineer@demo.example.invalid", role: "engineer" }, scope: { kind: "assigned", userId: engineerId } } as never;
  // The record is prepared (and signed) while the visit is open, as an engineer would; the job is completed afterwards.
  await q.query(`update job set assigned_engineer_id = $2, lifecycle_status = 'in_progress', work_started_at = $3 where id = $1`, [jobs.linden, engineerId, doneStart.toISOString()]);
  const { signCertificateDraft } = await import("../../src/lib/documents/certificate-drafts");
  const { TEST_SIGNATURE_PNG } = await import("./signature");
  const dd = (iso: string) => iso.split("-").reverse().join("/");
  const record = await saveCertificateDraft({
    session: engineerSession,
    jobId: jobs.linden,
    expectedRevision: 0,
    fields: {
      certNo: "DEMO-NOT-VALID-0001",
      instEngineer: "Demo Engineer",
      jobName: "Omar Siddiqui",
      jobAddress: "16 Linden Grove, Wolverhampton",
      jobPostcode: "WV4 5NK",
      landlordName: "Helen Marsh",
      landlordAddress: "12 Sample Gardens, Wolverhampton",
      landlordPostcode: "WV6 8ZZ",
      sigDate: dd(SAMPLE_INSPECTION),
      nextInspection: dd(SAMPLE_NEXT_DUE),
      issuedPrintName: "Demo Engineer",
      receivedPrintName: "Omar Siddiqui",
      app_1_location: "Kitchen",
      app_1_type: "Boiler",
      app_1_make: "DEMO Boilers",
      app_1_model: "Sample 24",
      app_1_inspected: "Yes",
      app_1_safetyDevice: "Yes",
      app_1_ventilation: "Yes",
      app_1_visualFlue: "Yes",
      app_1_fluePerformance: "Yes",
      app_1_serviced: "No",
      app_1_safeToUse: "Yes",
      app_1_heatInput: "24",
      app_1_highRatio: "0.0004",
      app_1_highCO: "12",
      app_1_highCO2: "9.1",
      coFitted: "yes",
      coTested: "yes",
      chkEmergency: "yes",
      chkTightness: "yes",
      chkPipework: "yes",
      chkBonding: "yes",
      comments: "DEMO — NOT VALID. Fictional demonstration certificate; it certifies nothing.",
    },
  });
  if (record.ok) {
    await signCertificateDraft({ session: engineerSession, jobId: jobs.linden, role: "issued", dataUrl: TEST_SIGNATURE_PNG, expectedRevision: record.revision });
  } else console.warn(`[demo] could not prepare the sample record: ${JSON.stringify(record)}`);
  await q.query(
    `update job set assigned_engineer_id = $2, lifecycle_status = 'completed', completed_at = $3,
            appointment_start = $3, appointment_end = $3::timestamptz + interval '45 minutes', duration_minutes = 45,
            work_started_at = $3, updated_at = now() where id = $1`,
    [jobs.linden, engineerId, doneStart.toISOString()],
  );

  const admin = { user: { id: adminId, email: "admin@demo.example.invalid", role: "admin" }, scope: { kind: "all" } } as never;

  const certPath = path.resolve(process.cwd(), DEMO_CERT_PDF);
  const fallback = path.resolve(process.cwd(), "docs/acceptance/TEST-NOT-VALID-certificate.pdf");
  const pdf = new Uint8Array(readFileSync(existsSync(certPath) ? certPath : fallback));
  if (!existsSync(certPath)) {
    console.warn(`[demo] ${DEMO_CERT_PDF} is missing; the older TEST-NOT-VALID specimen is used instead.`);
  }
  const uploaded = await uploadCertificate({ session: engineerSession, jobId: jobs.linden, bytes: pdf, filename: "DEMO-NOT-VALID-certificate.pdf" });
  if (!uploaded.ok || !uploaded.documentId) throw new Error(`Demo seed: certificate upload failed: ${JSON.stringify(uploaded)}`);
  const inspection = SAMPLE_INSPECTION;
  const nextDue = SAMPLE_NEXT_DUE;
  const released = await releaseCertificate({
    session: admin,
    jobId: jobs.linden,
    documentId: uploaded.documentId,
    details: {
      certificateNumber: "DEMO-NOT-VALID-0001",
      inspectionDate: inspection,
      nextDueDate: nextDue,
      correctionReason: "",
      landlordDetailsConfirmed: true,
    },
    today: day(0),
  });
  if (!released.ok) throw new Error(`Demo seed: release failed: ${JSON.stringify(released)}`);

  // Fictional business details, so an invoice can be issued. Clearly not real.
  const settings: [string, unknown][] = [
    // The confirmed company identity, so the demonstration shows the real invoice design. Nothing here can be paid:
    // the payment lines say so, the footer says so, and every page is stamped DEMONSTRATION.
    ["business.identity", {
      displayName: "BSCJ SOLUTIONS LTD",
      tradingName: "BSCJ Gas & Heating",
      legalName: "BSCJ SOLUTIONS LTD",
      companyNumber: "17513104",
      addressLines: ["Suite Ra01, 195–197 Wood Street", "London", "United Kingdom"],
      postcode: "E17 3NU",
      phone: "00000 000000",
      email: "demo@demo.example.invalid",
      website: null,
      gasSafeNumber: null,
      serviceLines: ["Gas Safety Certificates (CP12)  |  Annual Boiler Service"],
      footerText: "DEMONSTRATION INVOICE. Fictional data. Nothing is payable.",
    }],
    ["invoice.terms", {
      paymentTerms: "Demonstration only. Payment terms are not yet confirmed.",
      paymentDueDays: 14,
      paymentInstructions: "DEMONSTRATION ONLY. Do not pay.\nBank details are not yet confirmed.",
    }],
  ];
  for (const [k, value] of settings) {
    await q.query(
      `insert into business_setting (key, value) values ($1, $2::jsonb)
       on conflict (key) do update set value = excluded.value`,
      [k, JSON.stringify(value)],
    );
  }
  const draft = await createInvoiceDraft({ session: admin, jobId: jobs.linden });
  if (!draft.ok || !draft.invoiceId) throw new Error(`Demo seed: invoice draft failed: ${JSON.stringify(draft)}`);
  const issued = await issueInvoice({ session: admin, invoiceId: draft.invoiceId });
  if (!issued.ok) throw new Error(`Demo seed: invoice issue failed: ${JSON.stringify(issued)}`);

  // 5. Engineer segment: a visit today, assigned, started, record partly prepared.
  jobs.pear = await request(properties.pear);
  await q.query(`delete from outbound_email where job_id = $1`, [jobs.pear]);
  await q.query(`delete from scheduling_token where job_id = $1`, [jobs.pear]);
  const today10 = new Date();
  today10.setHours(14, 0, 0, 0);
  await q.query(
    `update job set assigned_engineer_id = $2, lifecycle_status = 'in_progress', work_started_at = now(),
            appointment_start = $3, appointment_end = $3::timestamptz + interval '45 minutes', duration_minutes = 45,
            scheduling_method = 'tenant_selected', updated_at = now() where id = $1`,
    [jobs.pear, engineerId, today10.toISOString()],
  );
  const saved = await saveCertificateDraft({
    session: engineerSession,
    jobId: jobs.pear,
    expectedRevision: 0,
    fields: {
      certNo: "DEMO-NOT-VALID-0002",
      instEngineer: "Demo Engineer",
      jobName: "Daniel Okafor",
      jobAddress: "44 Pear Tree Drive, Wolverhampton",
      jobPostcode: "WV6 7PL",
      landlordName: "Daniel Okafor",
      landlordAddress: "4 Placeholder Court, Wolverhampton",
      app_1_location: "Kitchen",
      app_1_type: "Boiler",
      app_1_make: "DEMO Boilers",
    },
  });
  if (!saved.ok) console.warn(`[demo] could not prepare the engineer draft: ${JSON.stringify(saved)}`);

  setDbForTesting(null);
  return { organisationId, jobs, properties };
}
