import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { normaliseUkMobile } from "./mobile";
import { readSmsConfig } from "./config";
import { advances, sendSms, twilioSignature, verifyTwilioSignature } from "./twilio";
import { renderConfirmationSms, renderInvitationSms } from "./render";

const ENV = {
  SMS_ENABLED: "1", TWILIO_ACCOUNT_SID: `AC${"b".repeat(32)}`, TWILIO_AUTH_TOKEN: "t", SMS_SENDER_ID: "BSCJ",
  SMS_STATUS_CALLBACK_URL: "https://x.example.invalid/cb", SMS_DAILY_SEND_LIMIT: "3",
};

describe("UK mobile numbers", () => {
  test("accepted forms normalise to E.164", () => {
    for (const n of ["07700 900123", "+44 7700 900123", "0044 7700 900123", "447700900123", "(07700) 900-123"]) {
      assert.equal(normaliseUkMobile(n), "+447700900123", n);
    }
  });
  test("landlines, short, long, foreign, personal-number and junk are rejected", () => {
    for (const n of ["01902 000001", "07700 90012", "07700 9001234", "+33 6 12 34 56 78", "070 1234 5678", "076 0000 0000", "abc", "", null, undefined]) {
      assert.equal(normaliseUkMobile(n as never), null, String(n));
    }
  });
});

describe("configuration is off unless complete", () => {
  test("switch off, partial, malformed and complete", () => {
    assert.deepEqual(readSmsConfig({}), { enabled: false, reason: "switch_off" });
    assert.deepEqual(readSmsConfig({ ...ENV, SMS_ENABLED: "true" }), { enabled: false, reason: "switch_off" });
    for (const drop of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SMS_SENDER_ID", "SMS_STATUS_CALLBACK_URL", "SMS_DAILY_SEND_LIMIT"]) {
      assert.deepEqual(readSmsConfig({ ...ENV, [drop]: undefined }), { enabled: false, reason: "not_configured" }, drop);
    }
    assert.equal(readSmsConfig({ ...ENV, SMS_SENDER_ID: "Too Long Name!" }).enabled, false);
    assert.equal(readSmsConfig({ ...ENV, SMS_SENDER_ID: "12345" }).enabled, false, "an all-digit sender is not an alphanumeric sender id");
    assert.equal(readSmsConfig({ ...ENV, SMS_STATUS_CALLBACK_URL: "http://x.example.invalid" }).enabled, false, "https only");
    assert.equal(readSmsConfig({ ...ENV, TWILIO_ACCOUNT_SID: "nope" }).enabled, false);
    assert.equal(readSmsConfig({ ...ENV, SMS_DAILY_SEND_LIMIT: "many" }).enabled, false);
    const ok = readSmsConfig({ ...ENV, SMS_ALLOWED_RECIPIENTS: "+447700900123, +447700900124" });
    assert.ok(ok.enabled && ok.dailyLimit === 3 && ok.allowed?.length === 2);
  });
});

describe("the provider's signature", () => {
  test("matches the provider's published worked example", () => {
    const params = { CallSid: "CA1234567890ABCDE", Caller: "+14158675310", Digits: "1234", From: "+14158675310", To: "+18005551212" };
    const signature = twilioSignature("12345", "https://example.com/myapp.php?foo=1&bar=2", params);
    assert.equal(signature, "L/OH5YylLD5NRKLltdqwSvS0BnU=");
  });
  test("verifies, and rejects any change of token, url, parameter or signature", () => {
    const params = { MessageSid: "SM1", MessageStatus: "delivered" };
    const good = twilioSignature("tok", "https://a.example.invalid/x", params);
    assert.equal(verifyTwilioSignature("tok", "https://a.example.invalid/x", params, good), true);
    assert.equal(verifyTwilioSignature("tok2", "https://a.example.invalid/x", params, good), false);
    assert.equal(verifyTwilioSignature("tok", "https://a.example.invalid/y", params, good), false);
    assert.equal(verifyTwilioSignature("tok", "https://a.example.invalid/x", { ...params, MessageStatus: "failed" }, good), false);
    assert.equal(verifyTwilioSignature("tok", "https://a.example.invalid/x", params, null), false);
    assert.equal(verifyTwilioSignature("tok", "https://a.example.invalid/x", params, good.slice(1)), false);
  });
});

describe("status ordering", () => {
  test("only forward moves; equal and unknown never", () => {
    assert.equal(advances(null, "accepted"), true);
    assert.equal(advances("accepted", "sent"), true);
    assert.equal(advances("sent", "delivered"), true);
    assert.equal(advances("delivered", "sent"), false);
    assert.equal(advances("delivered", "delivered"), false);
    assert.equal(advances("undelivered", "delivered"), false);
    assert.equal(advances("sent", "read"), false);
  });
});

describe("sending", () => {
  const config = readSmsConfig({ ...ENV, SMS_ALLOWED_RECIPIENTS: "+447700900123" });
  const reply = (status: number, body: unknown = {}) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
  const send = (fetchImpl: typeof fetch, over: Partial<Parameters<typeof sendSms>[0]> = {}) =>
    sendSms({ to: "+447700900123", body: "hello", sentInLast24h: 0, config, fetchImpl, ...over });

  test("each outcome is classified, and only a clean rate limit is retryable", async () => {
    assert.deepEqual(await send(reply(201, { sid: `SM${"c".repeat(32)}` })), { status: "accepted", providerMessageId: `SM${"c".repeat(32)}` });
    assert.equal((await send(reply(429))).status, "rate_limited");
    assert.equal((await send(reply(500))).status, "uncertain");
    assert.equal((await send(reply(401))).status, "rejected");
    assert.equal((await send(reply(400))).status, "rejected");
    assert.equal((await send(reply(200, { nope: 1 }))).status, "uncertain", "a 2xx we cannot read may have been sent");
    assert.equal((await send((async () => { throw new Error("x"); }) as never)).status, "uncertain");
  });
  test("allow-list, daily limit and switch are checked before any request", async () => {
    let called = 0;
    const spy = (async () => { called += 1; return new Response("{}", { status: 201 }); }) as typeof fetch;
    assert.equal((await send(spy, { to: "+447700900999" })).status, "recipient_not_allowed");
    assert.equal((await send(spy, { sentInLast24h: 3 })).status, "budget_exhausted");
    assert.equal((await send(spy, { config: readSmsConfig({}) })).status, "not_enabled");
    assert.equal(called, 0);
  });
  test("the request carries the sender id and callback, and the credentials only in the header", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    await send((async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(JSON.stringify({ sid: `SM${"d".repeat(32)}` }), { status: 201 }); }) as never);
    const body = String((seen!.init.body as URLSearchParams).toString());
    assert.match(body, /From=BSCJ/);
    assert.match(body, /StatusCallback=https%3A%2F%2Fx\.example\.invalid%2Fcb/);
    assert.doesNotMatch(body + seen!.url, /AUTH|token/i);
    assert.match(String((seen!.init.headers as Record<string, string>).Authorization), /^Basic /);
  });
});

describe("what the tenant reads", () => {
  test("identifies BSCJ, says replies are not read, gives the number, and stays short", () => {
    const invitation = renderInvitationSms({ address: "14, Fixture Street, Wolverhampton", link: "https://x.example.invalid/schedule/abc", expiresOn: "Saturday, 13 March 2027" });
    const confirmation = renderConfirmationSms({ address: "14, Fixture Street, Wolverhampton", when: "Tuesday, 2 March 2027 at 10:00" });
    for (const text of [invitation, confirmation]) {
      assert.match(text, /^BSCJ Gas & Heating:/);
      assert.match(text, /not read/);
      assert.match(text, /07494 949648/);
      assert.ok(text.length <= 306, `${text.length} characters: more than two segments`);
      assert.match(text, /^[\x20-\x7e]+$/, "plain ASCII, so the cheaper encoding is used");
    }
  });
});
