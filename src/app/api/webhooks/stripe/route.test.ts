import { test, describe, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

/**
 * The webhook route hands the **raw body, unchanged**, and the signature header
 * to the verifier, applies no session or origin check (a provider is not a
 * browser), and answers with the verifier's status and nothing else.
 */

let received: { rawBody: string; signature: string | null }[] = [];
let reply: { status: number; body: unknown } = { status: 200, body: { received: true } };

mock.module("@/lib/payments/events", {
  namedExports: {
    receiveStripeEvent: async (input: { rawBody: string; signature: string | null }) => {
      received.push(input);
      return reply;
    },
  },
});

const { POST } = await import("./route");

const post = (body: string, headers: Record<string, string> = {}) =>
  new Request("https://bscj.example/api/webhooks/stripe", { method: "POST", body, headers });

beforeEach(() => {
  received = [];
  reply = { status: 200, body: { received: true } };
});

describe("the Stripe webhook route", () => {
  test("passes the exact bytes and the signature header through", async () => {
    const raw = '{"id": "evt_1",   "type":"x"}\n'; // odd spacing must survive
    const response = await POST(post(raw, { "stripe-signature": "t=1,v1=abc" }));
    assert.equal(response.status, 200);
    assert.deepEqual(received, [{ rawBody: raw, signature: "t=1,v1=abc" }]);
    assert.equal(response.headers.get("cache-control"), "no-store");
  });

  test("needs no cookie and no origin: a provider's server sends neither", async () => {
    const response = await POST(post("{}", {}));
    assert.equal(response.status, 200);
    assert.equal(received[0].signature, null, "verification, not the route, decides what that means");
  });

  test("relays refusals without detail", async () => {
    reply = { status: 400, body: { error: "invalid" } };
    const response = await POST(post("{}"));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "invalid" });
  });

  test("an enormous body is refused before it is verified", async () => {
    const response = await POST(post("x".repeat(1_000_001)));
    assert.equal(response.status, 400);
    assert.equal(received.length, 0);
  });
});
