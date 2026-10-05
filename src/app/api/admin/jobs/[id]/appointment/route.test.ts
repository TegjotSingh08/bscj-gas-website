import { test, describe, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

/**
 * The office's booking endpoint refuses before it does anything.
 *
 * Who is calling and whether our own page asked are decided here; what the job
 * may become is decided by the service, which these tests replace with a
 * counter so a refusal is visibly a refusal and not a coincidence.
 */

const ORIGIN = "https://bscj.example";

let session: { user: { id: string; email: string; role: string } } | null;
class WrongAudienceError extends Error {}
class NotPermittedError extends Error {}

mock.module("@/lib/auth/session", {
  namedExports: {
    requireAdminOrThrow: async () => {
      if (!session || session.user.role !== "admin") throw new WrongAudienceError("no");
      return session;
    },
  },
});
mock.module("@/lib/auth/roles", { namedExports: { NotPermittedError } });

let calls: Record<string, unknown>[] = [];
let next: unknown = { status: "confirmed", start: new Date("2026-11-02T12:00:00Z"), end: new Date("2026-11-02T12:45:00Z"), mode: "initial" };
mock.module("@/lib/scheduling/office", {
  namedExports: {
    officeSchedule: async (input: Record<string, unknown>) => {
      calls.push(input);
      if (next instanceof Error) throw next;
      return next;
    },
  },
});

const { POST } = await import("./route");

function request(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}/api/admin/jobs/job-1/appointment`, {
    method: "POST",
    headers: { origin: ORIGIN, host: "bscj.example", "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
const context = { params: Promise.resolve({ id: "job-1" }) };
const good = { slotStart: "2026-11-02T12:00:00.000Z", holdToken: "a".repeat(64) };

beforeEach(() => {
  session = { user: { id: "admin-1", email: "admin@example.invalid", role: "admin" } };
  calls = [];
  next = { status: "confirmed", start: new Date("2026-11-02T12:00:00Z"), end: new Date("2026-11-02T12:45:00Z"), mode: "initial" };
});

describe("the office booking endpoint", () => {
  test("an administrator books", async () => {
    const response = await POST(request(good), context);
    assert.equal(response.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].jobId, "job-1");
  });

  test("a caller who is not an administrator is refused and the service is never called", async () => {
    for (const role of ["engineer", "agent_owner"]) {
      session = { user: { id: "u", email: "u@example.invalid", role } };
      assert.equal((await POST(request(good), context)).status, 401);
    }
    session = null;
    assert.equal((await POST(request(good), context)).status, 401);
    assert.equal(calls.length, 0);
  });

  test("a cross-site post is refused before the session is read", async () => {
    const response = await POST(request(good, { origin: "https://evil.example" }), context);
    assert.equal(response.status, 401);
    assert.equal(calls.length, 0);
  });

  test("nothing but a slot, a hold and the acknowledgement is read from the body", async () => {
    await POST(
      request({ ...good, status: "completed", price: 1, durationMinutes: 5, jobId: "other", acknowledgedLateBooking: "yes" }),
      context,
    );
    assert.deepEqual(Object.keys(calls[0]).sort(), [
      "acknowledgedLateBooking",
      "holdToken",
      "jobId",
      "session",
      "slotStart",
    ]);
    assert.equal(calls[0].jobId, "job-1");
    assert.equal(calls[0].acknowledgedLateBooking, false, "only literal true acknowledges");
  });

  test("bad bodies are 400, a refusal carries its reason, a throw is a 503 not a 500", async () => {
    assert.equal((await POST(request("not json"), context)).status, 400);
    assert.equal((await POST(request({}), context)).status, 400);

    next = { status: "refused", reason: "The visit has started." };
    const refused = await POST(request(good), context);
    assert.equal(refused.status, 409);
    assert.equal(((await refused.json()) as { message: string }).message, "The visit has started.");

    next = new Error("driver blew up with a connection string");
    const failed = await POST(request(good), context);
    assert.equal(failed.status, 503);
    assert.doesNotMatch(JSON.stringify(await failed.json()), /connection string/);

    next = new NotPermittedError("engineer may not job:schedule");
    assert.equal((await POST(request(good), context)).status, 401);
  });
});
