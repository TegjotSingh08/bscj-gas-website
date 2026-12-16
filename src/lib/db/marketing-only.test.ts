import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";

import { getDb, isDatabaseConfigured, setDbForTesting, requireDb } from "./client";

describe("a marketing-only deployment has no operational database", () => {
  afterEach(() => {
    delete process.env.BSCJ_MARKETING_ONLY;
    delete process.env.DATABASE_URL;
    setDbForTesting(null);
  });

  test("a DATABASE_URL is ignored, so nothing can connect to V2 data", () => {
    process.env.DATABASE_URL = "postgres://user:pw@db.example.invalid/x";
    process.env.BSCJ_MARKETING_ONLY = "1";
    assert.equal(isDatabaseConfigured(), false);
    assert.equal(getDb(), null);
    assert.throws(() => requireDb());
  });

  test("even an already-open handle is not handed out", () => {
    setDbForTesting({} as never);
    process.env.BSCJ_MARKETING_ONLY = "1";
    assert.equal(getDb(), null);
  });

  test("without the switch nothing changes", () => {
    process.env.DATABASE_URL = "postgres://user:pw@db.example.invalid/x";
    assert.equal(isDatabaseConfigured(), true);
  });
});
