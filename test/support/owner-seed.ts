/**
 * Made-up private work and money, added to the fictional agency portfolio.
 *
 * **Practice data only**, for the disposable database. The states are chosen
 * so that every figure on the owner's overview has something to count and
 * something to leave out. Completed, issued and paid are set by the
 * application's own functions where they exist.
 *
 * It returns website bookings for the calendar substitute: one that is already
 * a job here, and two that are not, written in the live website's own format.
 */

import type { Connection } from "./disposable-postgres";
import { day, type DemoSeedResult } from "./demo-seed";

export type WebsiteEntry = { id: string; service: string; name: string; phone: string; email: string; address: string; price: string; start: Date; minutes: number; created: Date };

const at = (offset: number, hour: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(hour, 0, 0, 0);
  return d;
};

export async function seedOwnerRecords(connection: Connection, demo: DemoSeedResult): Promise<WebsiteEntry[]> {
  const q = connection.client;
  const { setDbForTesting } = await import("../../src/lib/db/client");
  setDbForTesting(connection.db as never);
  const { persistWebsiteBooking } = await import("../../src/lib/jobs/persist-booking");
  const { bookingReference } = await import("../../src/lib/booking/reference");
  const { createInvoiceDraft, issueInvoice, markInvoicePaid, voidInvoice } = await import("../../src/lib/invoices/invoices");
  const { createAgentJob } = await import("../../src/lib/jobs/create-agent-job");

  const id = async (sql: string, params: unknown[] = []) => (await q.query(sql, params)).rows[0]?.id as string;
  const adminId = await id(`select id from app_user where email = 'admin@demo.example.invalid'`);
  const engineerId = await id(`select id from app_user where email = 'engineer@demo.example.invalid'`);
  const agentId = await id(`select id from app_user where email = 'agent@demo.example.invalid'`);
  const admin = { user: { id: adminId, email: "admin@demo.example.invalid", role: "admin" }, scope: { kind: "all" } } as never;

  const book = async (n: number, name: string, house: string, street: string, postcode: string, product: "cp12" | "boiler-service" | "cp12-boiler-service", start: Date) => {
    const eventId = `bscjpractice${n}`;
    const price = { cp12: 45, "boiler-service": 60, "cp12-boiler-service": 90 }[product];
    const minutes = product === "cp12" ? 45 : 60;
    const result = await persistWebsiteBooking({
      reference: bookingReference(eventId), idempotencyKey: `practice-${n}`, calendarEventId: eventId, customerType: "homeowner", fullName: name,
      email: `private${n}@demo.example.invalid`, phone: `07700 9004${String(n).padStart(2, "0")}`, houseOrName: house, street, town: "Wolverhampton", postcode, accessNotes: null,
      productId: product, applianceCount: product === "boiler-service" ? null : 1, extraAppliances: 0, extraAppliancePrice: 15, priceTotal: price,
      appointmentStart: start, appointmentEnd: new Date(start.getTime() + minutes * 60_000), durationMinutes: minutes,
    });
    if (result.status !== "created") throw new Error(`Practice booking ${n}: ${JSON.stringify(result)}`);
    // The website never asks for a billing address; the office enters one before invoicing.
    await q.query(`update customer set billing_address_lines = $2::jsonb, billing_postcode = $3 where id = (select customer_id from job where id = $1)`, [result.jobId, JSON.stringify([`${house} ${street}`, "Wolverhampton"]), postcode]);
    return result.jobId;
  };
  const complete = (jobId: string, when: Date) =>
    q.query(`update job set lifecycle_status = 'completed', assigned_engineer_id = $2, work_started_at = $3, completed_at = $3::timestamptz + interval '45 minutes', appointment_start = $3, updated_at = now() where id = $1`, [jobId, engineerId, when.toISOString()]);
  const invoice = async (jobId: string) => {
    const draft = await createInvoiceDraft({ session: admin, jobId });
    if (!draft.ok || !draft.invoiceId) throw new Error(`Practice draft: ${JSON.stringify(draft)}`);
    const issued = await issueInvoice({ session: admin, invoiceId: draft.invoiceId });
    if (!issued.ok) throw new Error(`Practice issue: ${JSON.stringify(issued)}`);
    return draft.invoiceId;
  };
  const paid = async (invoiceId: string, on: string) => {
    const result = await markInvoicePaid({ session: admin, invoiceId, paidOn: on, note: "Practice record" });
    if (!result.ok) throw new Error(`Practice payment: ${JSON.stringify(result)}`);
  };

  // Paid this month, and in earlier months.
  const history: [number, string, "cp12" | "boiler-service" | "cp12-boiler-service"][] = [
    [-3, "Nadia Flint", "cp12-boiler-service"], [-9, "Owen Pike", "boiler-service"], [-41, "Leah Moss", "cp12"], [-47, "Imran Dale", "cp12-boiler-service"],
    [-74, "Faye Holt", "cp12"], [-101, "Ravi Stone", "boiler-service"], [-108, "June Marsh", "cp12"], [-132, "Kit Barrow", "cp12-boiler-service"],
  ];
  let n = 0;
  for (const [offset, name, product] of history) {
    n += 1;
    const jobId = await book(n, name, String(10 + n), "Practice Road", "WV1 4AB", product, at(offset, 10));
    await complete(jobId, at(offset, 10));
    await paid(await invoice(jobId), day(Math.min(offset + 1, 0)));
  }
  // Issued and past its due date. Issue dates are fixed at issue, so the due date alone is moved back.
  const late = await book(++n, "Colin Frost", "3", "Sample Mews", "WV2 1CD", "cp12", at(-24, 13));
  await complete(late, at(-24, 13));
  await q.query(`update invoice set due_date = $2 where id = $1`, [await invoice(late), day(-8)]);
  // Issued then voided: counts nowhere, and the job is to be invoiced again.
  const redo = await book(++n, "Tara Quinn", "8", "Sample Mews", "WV2 1CD", "boiler-service", at(-6, 9));
  await complete(redo, at(-6, 9));
  await voidInvoice({ session: admin, invoiceId: await invoice(redo), reason: "Practice: wrong address" });
  // Ahead: one today with nobody allocated, one allocated, one next week.
  const todayJob = await book(++n, "Mina Clarke", "21", "Example Lane", "WV3 9EF", "cp12", at(0, 16));
  const next = await book(++n, "Joel Hart", "6", "Example Lane", "WV3 9EF", "cp12-boiler-service", at(2, 11));
  await q.query(`update job set lifecycle_status = 'engineer_assigned', assigned_engineer_id = $2 where id = $1`, [next, engineerId]);
  await book(++n, "Ada Frame", "40", "Placeholder Hill", "WV6 0GH", "boiler-service", at(5, 14));
  void todayJob;

  // Agency requests with something for the office to do.
  const ask = async (propertyId: string, key: string, access?: Record<string, unknown>) => {
    const result = await createAgentJob(demo.organisationId, { propertyId, productId: "cp12", applianceCount: 1, requestedAsap: true, completeByDate: null, notes: null, submissionKey: key, access: access as never }, agentId);
    if (result.status !== "created") throw new Error(`Practice request: ${JSON.stringify(result)}`);
    return result.jobId;
  };
  await ask(demo.properties.birch!, "practice-phone-only");
  // The code is made up, sealed like a real one, and shown only on the job page and to the assigned engineer.
  await ask(demo.properties.mason!, "practice-key-safe", { occupancy: "vacant", method: "key_safe", safeLocation: "By the side gate (practice)", safeCode: "0000", accessHours: "Any weekday" });
  const failed = await ask(demo.properties.station!, "practice-undelivered");
  await q.query(`update outbound_email set state = 'failed', attempts = 5, last_error = 'practice_bounce' where job_id = $1 and kind = 'tenant-scheduling-invitation'`, [failed]);

  setDbForTesting(null);
  const entry = (eventId: string, name: string, address: string, service: string, price: string, start: Date, created: Date): WebsiteEntry => ({ id: eventId, service, name, phone: "+447700900499", email: "website@demo.example.invalid", address, price, start, minutes: 45, created });
  return [
    entry("bscjpractice12", "Joel Hart", "6 Example Lane, Wolverhampton, WV3 9EF", "CP12 + Annual Boiler Service", "£90 total (£90 base)", at(2, 11), at(-4, 12)),
    entry("bscjpracticew1", "Vera Lane", "52 Specimen Street, Wolverhampton, WV10 1JK", "CP12 + Annual Boiler Service", "£90 total (£90 base)", at(-20, 10), at(-23, 18)),
    entry("bscjpracticew2", "Hugh Bell", "9 Specimen Street, Wolverhampton, WV10 1JK", "Gas Safety Certificate (CP12)", "£45 total (£45 base)", at(4, 11), at(-1, 9)),
  ];
}

/** The calendar substitute's starting state, holding those entries as the live website writes them. */
export function calendarFixture(entries: readonly WebsiteEntry[]) {
  return {
    events: Object.fromEntries(
      entries.map((e) => [
        e.id,
        {
          id: e.id, status: "confirmed", summary: "Practice booking", start: e.start.toISOString(), end: new Date(e.start.getTime() + e.minutes * 60_000).toISOString(), created: e.created.toISOString(),
          description: [`Service: ${e.service}`, `Appointment: ${e.minutes} minutes`, "", `Customer: ${e.name}`, `Phone: ${e.phone}`, `Email: ${e.email}`, "Customer type: Homeowner", "", `Property: ${e.address}`, "Tenant: not applicable", "Access notes: none given", "Address: confirmed by customer at booking", "", "Appliances: 1", `Price: ${e.price}`, "Payment: after completion", "", "Terms accepted: v2026-08-31", "", "Booking source: website"].join("\n"),
        },
      ]),
    ),
    store: {}, log: [], mail: [],
  };
}
